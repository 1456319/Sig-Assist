"""Read selected public-installer CIL metadata; never load or execute vendor code.

Research dependency: dnfile==0.18.0, dncil==1.0.2. Not a runtime component.
Only the pinned public assembly is accepted; output contains selected method
instructions and source provenance, not a workstation capture or API response.
"""
import argparse
import hashlib
import json
from pathlib import Path

import dnfile
from dncil.cil.body import CilMethodBody
from dncil.cil.body.reader import CilMethodBodyReaderBytes

SOURCE_COMMIT = "54492b1d148ae844aa6442c98480e029ba3a57de"
SOURCE_PATH = "installers/FrameworkLtc_binaries/filXMt_V.LoITCtnmlC_NZfA6vkA8g"
SOURCE_SHA256 = "890a0a076e4ffa4d8d0b56a2726bc5a300aa38d741d334ddf77cbe0dfbc0803d"
SOURCE_SIZE = 24696832
TYPE_NAMESPACE = "SoftWriters.FrameworkLtc.Services"
TYPE_NAME = "TranslateSigService"


def inspect_preview(pe):
    def operand(value):
        if hasattr(value, "value"):
            token = value.value
            table, rid = token >> 24, token & 0xFFFFFF
            if table == 0x70:
                return {"string": pe.net.user_strings.get(rid).value}
            row = pe.net.mdtables.tables[table].rows[rid - 1]
            name = str(getattr(row, "Name", getattr(row, "TypeName", "")))
            parent = getattr(row, "Class", None)
            if parent:
                parent = parent.row
                name = str(getattr(parent, "TypeNamespace", "")) + "." + str(getattr(parent, "TypeName", "")) + "::" + name
            return {"token": hex(token), "name": name}
        if isinstance(value, list):
            return [operand(item) for item in value]
        # Local/Argument operands have diagnostic string representations.
        return value if value is None or isinstance(value, (str, int, float)) else str(value)

    outer = next(row for row in pe.net.mdtables.TypeDef
                 if str(row.TypeName) == TYPE_NAME and str(row.TypeNamespace) == TYPE_NAMESPACE)
    targets = [outer] + [row.NestedClass.row for row in pe.net.mdtables.NestedClass
                         if row.EnclosingClass.row is outer]
    methods = []
    for target in targets:
        for method in target.MethodList:
            row = method.row
            if not row.Rva:
                continue
            body = CilMethodBody(CilMethodBodyReaderBytes(pe.get_data(row.Rva)))
            methods.append({
                "type": str(target.TypeName), "method": str(row.Name),
                "methodDefToken": hex(0x06000000 + method.row_index),
                "rva": row.Rva, "headerSize": body.header_size,
                "instructions": [{"bodyOffset": instruction.offset,
                                  "op": instruction.opcode.name,
                                  "operand": operand(instruction.operand)}
                                 for instruction in body.instructions],
            })
    return {"sourceCommit": SOURCE_COMMIT, "sourcePath": SOURCE_PATH,
            "sourceSha256": SOURCE_SHA256, "sourceSize": SOURCE_SIZE,
            "type": TYPE_NAMESPACE + "." + TYPE_NAME,
            "evidence": "Static CIL only; no vendor execution, endpoint or site dictionary access.",
            "offsetConvention": "Body offsets include the method header; subtract headerSize for IL offsets.",
            "methods": methods}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assembly", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    data = args.assembly.read_bytes()
    if len(data) != SOURCE_SIZE or hashlib.sha256(data).hexdigest() != SOURCE_SHA256:
        parser.error("Assembly does not match the pinned public installer artifact.")
    result = inspect_preview(dnfile.dnPE(data=data, clr_lazy_load=True))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"sourceSha256": SOURCE_SHA256, "methods": len(result["methods"])}))


if __name__ == "__main__":
    main()
