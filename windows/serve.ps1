param(
    [int]$Port = 4173,
    [switch]$NoBrowser
)
# Canonical server lives at windows-demo/Serve-Demo.ps1.
# Kept as a forwarding shim for legacy callers (e.g., scripts/package-windows.mjs).
$canonical = Join-Path $PSScriptRoot 'Serve-Demo.ps1'
if (-not (Test-Path -LiteralPath $canonical -PathType Leaf)) {
    $canonical = Join-Path (Split-Path -Parent $PSScriptRoot) 'windows-demo\Serve-Demo.ps1'
}
if (-not (Test-Path -LiteralPath $canonical -PathType Leaf)) {
    throw 'The canonical server script (Serve-Demo.ps1) is missing. Extract the complete Windows demo ZIP first.'
}
& $canonical -PreferApp @PSBoundParameters
