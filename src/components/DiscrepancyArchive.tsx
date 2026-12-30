import { caseSummary, downloadSummary } from '../lib/diagnostics/shareable';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getCitrixStorageAdapter } from '../lib/citrixStorage';
import { DISCREPANCY_SAVED_EVENT, exportDiscrepancyCases } from '../lib/discrepancyCases';
import { TranslationFeedbackQueue } from './TranslationFeedbackQueue';

export function DiscrepancyArchive() {
  const [count, setCount] = useState<number | null>(null);
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [archivedIds, setArchivedIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const reports = await getCitrixStorageAdapter().readDiscrepancies();
        if (active) {
          const current = reports.filter(r => !r.archivedAt).map(r => r.id);
          setActiveIds(current); setCount(current.length);
          setArchivedIds(reports.filter(r => r.archivedAt).map(r => r.id)); setError('');
        }
      } catch {
        if (active) setError('Could not read saved reports.');
      }
    };
    void refresh();
    window.addEventListener(DISCREPANCY_SAVED_EVENT, refresh);
    const unsubscribe = getCitrixStorageAdapter().onDirectoryConnected?.(refresh);
    return () => {
      active = false;
      window.removeEventListener(DISCREPANCY_SAVED_EVENT, refresh);
      unsubscribe?.();
    };
  }, []);

  const handleExport = async (scope: 'active' | 'archived' = 'active', privateCopy = false) => {
    setExporting(true);
    try {
      const bundle = await exportDiscrepancyCases(scope);
      if (!privateCopy) {
        downloadSummary(caseSummary(bundle.reports));
        toast.success('Downloaded case counts without directions, corrections or notes.');
        return;
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `sig-assist-cases-${bundle.exportedAt.replace(/[:.]/g, '-')}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast.success(`Exported ${bundle.caseCount} discrepancy reports.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Case export failed.');
    } finally {
      setExporting(false);
    }
  };

  const archive = async (archived: boolean) => {
    setExporting(true);
    try {
      await getCitrixStorageAdapter().setDiscrepanciesArchived(archived ? activeIds : archivedIds, archived);
      window.dispatchEvent(new Event(DISCREPANCY_SAVED_EVENT));
      toast.success(archived ? 'Current reports archived. New reports will start a fresh list.' : 'Archived reports restored to the current list.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update saved reports.');
    } finally { setExporting(false); }
  };

  return <section aria-label="Saved discrepancy cases" className="rounded-lg border border-border bg-card p-4 space-y-2">
    <TranslationFeedbackQueue />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm font-medium">{error || (count === null ? 'Loading saved reports…' : `${count} saved discrepancy reports`)}</p>
      <button type="button" onClick={() => handleExport()} disabled={exporting || !count || !!error}
        className="rounded border border-primary/30 px-3 py-2 text-sm text-primary disabled:opacity-50">
        {exporting ? 'Exporting…' : 'Export case summary'}
      </button>
    </div>
    <div className="flex flex-wrap gap-2 text-sm">
      <button type="button" disabled={exporting || !count || !!error} onClick={() => archive(true)} className="rounded border px-3 py-2 disabled:opacity-50">Archive current reports</button>
      {archivedIds.length > 0 && <>
        <span className="self-center">{archivedIds.length} archived reports</span>
        <button type="button" disabled={exporting || !!error} onClick={() => handleExport('archived')} className="rounded border px-3 py-2 disabled:opacity-50">Export archived summary</button>
        <button type="button" disabled={exporting || !!error} onClick={() => archive(false)} className="rounded border px-3 py-2 disabled:opacity-50">Restore archived reports</button>
      </>}
    </div>
    <p className="text-xs text-muted-foreground">Archive current reports clears the current list for your next session. Older cases remain saved and can be exported or restored. It does not clear your orders.</p>
    <p className="text-xs text-muted-foreground">Summary exports contain counts only. For replay or backup, save private cases before changing folders or clearing browser data.</p>
    <details className="text-xs">
      <summary className="cursor-pointer">Private case exports (contain patient data)</summary>
      <p>Keep these files local. They include PON, original directions, generated and corrected SIGs, and technician notes.</p>
      <button type="button" disabled={exporting || !count || !!error} onClick={() => handleExport('active', true)} className="underline mr-3">Export discrepancy cases</button>
      {archivedIds.length > 0 && <button type="button" disabled={exporting || !!error} onClick={() => handleExport('archived', true)} className="underline">Export archived reports</button>}
    </details>
  </section>;
}
