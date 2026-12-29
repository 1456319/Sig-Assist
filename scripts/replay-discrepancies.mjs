// Run locally with one or more private JSON exports. No listener, log of
// directions, patient identifiers or output files. Never import report code.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Independent check of explicit numeric "condition = dose" cells only.
// Preserve multiplicity across split orders. Prose actions, schedules, call
// scope and other comparison spellings still need their own regression tests.
function explicitDosePairs(text) {
  const pattern = /(?<![\d.])(\d+(?:\.\d+)?\s*[-–—]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*\+|[<>]=?\s*\d+(?:\.\d+)?)\s*=\s*(\d*\.?\d+)(?![\d.]?\d|\s*(?:MG|ML|MILLILITERS?)\b)(?:\s*(?:U|UNITS?|UNIS|UNITES)\b)?(?=$|[\s;&,/.])/gi;
  return Array.from(text.matchAll(pattern), m => m[1].replace(/\s/g, '').replace(/[–—]/g, '-') + '=' + Number(m[2]));
}

const paths = process.argv.slice(2);
if (!paths.length) throw new Error('Usage: node scripts/replay-discrepancies.mjs export.json [archive.json]');
const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
const seen = new Map();
const sources = new Set();
const summary = { reports: 0, duplicates: 0, drafts: 0, exactTechnicianText: 0, missingComments: 0, errors: 0,
  scales: { reports: 0, uniqueDirections: 0, draftsWithBands: 0, exactTechnicianText: 0, sourceDosePairs: 0,
    unmatchedSourceDosePairs: 0, sourceFallbacks: 0, unresolvedThreshold: 0, noiseRemoved: 0, overBudget: 0 } };
try {
  const { translateClinicalSig } = await server.ssrLoadModule('/src/lib/clinical/clinicalEngine.ts');
  const { looksLikeSlidingScale } = await server.ssrLoadModule('/src/lib/clinical/slidingScale.ts');
  const { currentScaleBudget } = await server.ssrLoadModule('/src/lib/reviewPolicy.ts');
  for (const path of paths) {
    let data;
    try { data = JSON.parse(await readFile(path, 'utf8')); }
    catch { throw new Error('Could not read discrepancy export.'); }
    if (data?.format !== 'sig-assist-discrepancy-cases' || !Array.isArray(data.reports)) throw new Error('Expected a discrepancy case export.');
    for (const record of data.reports) {
      const { id, rawProse, drugName, generatedSig, technicianSig, notes, context: c } = record ?? {};
      if (!id || typeof rawProse !== 'string' || typeof drugName !== 'string') { summary.errors++; continue; }
      const content = JSON.stringify([rawProse, drugName, generatedSig, technicianSig, notes, c]);
      if (seen.has(id)) {
        if (seen.get(id) !== content) throw new Error('Duplicate ID with conflicting contents. Replay exports individually.');
        summary.duplicates++;
        continue;
      }
      seen.set(id, content);
      summary.reports++;
      const saved = { log: console.log, warn: console.warn, error: console.error, debug: console.debug, info: console.info };
      try {
        console.log = console.warn = console.error = console.debug = console.info = () => {};
        if (!notes?.trim()) summary.missingComments++;
        const result = translateClinicalSig({ id: 'replay-' + summary.reports, pon: 'REPLAY', rawProse, drugName,
          sourceFormat: c?.iguana ? 'ncpdp_xml' : 'manual_text', defaultSigTemplate: c?.defaultSigTemplate,
          structuredSig: c?.iguana?.structuredSig, primaryDiagnosisDescription: c?.iguana?.primaryDiagnosisDescription },
        { exclusions: c?.exclusions ?? [] });
        if (result.primarySig.trim()) summary.drafts++;
        if (technicianSig && result.primarySig === technicianSig) summary.exactTechnicianText++;
        if (!looksLikeSlidingScale(rawProse, drugName)) continue;
        const parts = result.subOrders.map(s => s.suggestedSig);
        sources.add(rawProse);
        summary.scales.reports++;
        if (result.primarySig === technicianSig) summary.scales.exactTechnicianText++;
        const fallback = result.abnormalities.some(a => ['incomplete_sliding_scale', 'unverified_scheduled_scale_regimens'].includes(a.id));
        if (fallback) summary.scales.sourceFallbacks++;
        const rendered = fallback ? [] : explicitDosePairs(result.primarySig);
        for (const pair of explicitDosePairs(rawProse)) {
          summary.scales.sourceDosePairs++;
          const index = rendered.indexOf(pair);
          if (index === -1) summary.scales.unmatchedSourceDosePairs++;
          else rendered.splice(index, 1);
        }
        if (!fallback && /\d(?:\+|-\d+)?=\d+(?:\.\d+)?U\b/.test(result.primarySig)) summary.scales.draftsWithBands++;
        if (result.abnormalities.some(a => a.id === 'unresolved_scale_threshold')) summary.scales.unresolvedThreshold++;
        if (result.abnormalities.some(a => a.id === 'sliding_scale_noise_removed')) summary.scales.noiseRemoved++;
        if (currentScaleBudget(rawProse, drugName, parts, parts)?.overLimit) summary.scales.overBudget++;
      } catch { summary.errors++; }
      finally { Object.assign(console, saved); }
    }
  }
  summary.scales.uniqueDirections = sources.size;
  console.log(JSON.stringify(summary, null, 2));
  if (summary.errors || summary.drafts !== summary.reports) process.exitCode = 1;
} finally { await server.close(); }
