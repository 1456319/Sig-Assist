import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { OrderQueueView } from '../src/components/OrderQueueView';
import { ReviewContext } from '../src/hooks/use-review-session';
import * as clinicalEngine from '../src/lib/clinical/clinicalEngine';
import { saveOrder, sourceStamp } from '../src/lib/orderQueue';
import { reviewStamp } from '../src/lib/reviewPolicy';
import { traceLogger } from '../src/lib/diagnostics/traceLogger';

vi.mock('../src/components/IguanaConnectorPanel', () => ({ IguanaConnectorPanel: () => null }));
vi.mock('../src/lib/sigDatasetCapture', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/sigDatasetCapture')>(), queueSigSample: vi.fn(),
}));
afterEach(() => { cleanup(); traceLogger.clear(); vi.restoreAllMocks(); });

describe('queue Copy and direct Send use the same live sliding-scale draft group', () => {
  it.each([false, true])('recovers only after editing and re-review (split=%s)', split => {
    const source = { facility: 'DEMO', patientRef: 'DEMO', pon: 'SYNTHETIC-PON', drug: 'Synthetic insulin',
      directions: 'Inject according to sliding scale four times daily: 150-200=2U;201-250=4U.' };
    const first = 'CBS QID SS 150-200=2U';
    const long = split ? 'PLUS3U QID ' + 'X'.repeat(130) : 'C.B.S. QID S.S. ' + 'X'.repeat(231);
    const short = split ? 'PLUS3U QID' : first;
    const clinical = clinicalEngine.translateClinicalSig({ id: 'synthetic', pon: source.pon, drugName: source.drug, rawProse: source.directions, sourceFormat: 'manual_text' });
    const parts = split ? [
      { id: 'scale', label: 'Scale', suggestedSig: first, abnormalities: [] },
      { id: 'fixed', label: 'Fixed dose', suggestedSig: long, abnormalities: [] },
    ] : [{ id: 'single', label: 'Scale', suggestedSig: long, abnormalities: [] }];
    const result = { ...clinical, primarySig: split ? `${first} **SPLIT** ${long}` : long, subOrders: parts,
      abnormalities: [{ id: 'sliding_scale_budget_exceeded', tier: 'uncorrected_gap' as const, title: 'Initial length exceeded', message: 'Original suggestion was over budget.' }] };
    vi.spyOn(clinicalEngine, 'getCachedClinicalSig').mockReturnValue(result);
    const original = saveOrder([], source, long)[0];
    const order = { ...original, approved: reviewStamp(sourceStamp(original), long, []),
      subOrderApprovals: Object.fromEntries(parts.map(part => [part.id, reviewStamp(part.suggestedSig, part.suggestedSig, [])])) };
    function Queue() {
      const [orders, setOrders] = useState([order]);
      return <ReviewContext.Provider value={{ orders, setOrders, ready: true, exclusions: [], setExclusions: vi.fn(), policyRevision: 0 }}><OrderQueueView /></ReviewContext.Provider>;
    }
    render(<Queue />);
    fireEvent.click(screen.getByText(source.pon));
    const review = within(screen.getByRole('region', { name: 'Selected order review' }));
    fireEvent.click(review.getByRole('switch', { name: /I matched this patient/ }));
    const send = review.getByRole('button', { name: 'Send approved SIG to Framework' }) as HTMLButtonElement;
    const copies = () => review.getAllByRole('button', { name: /Copy [Rr]eviewed SIG/ }) as HTMLButtonElement[];
    expect(send.disabled).toBe(true);
    expect(copies().every(button => button.disabled)).toBe(true);
    expect(review.queryByText(/Initial length exceeded/)).toBeNull();
    const draft = review.getByLabelText(split ? 'Draft SIG (Fixed dose) · editable, uppercase' : 'Final SIG · editable, uppercase');
    fireEvent.change(draft, { target: { value: short } });
    expect(review.queryByRole('alert')).toBeNull();
    if (split) {
      fireEvent.change(review.getByRole('combobox', { name: /Order part to send/ }), { target: { value: 'fixed' } });
      fireEvent.click(review.getByRole('switch', { name: /I matched this patient/ }));
    }
    expect(send.disabled).toBe(true);
    const checkbox = split
      ? within(draft.closest('[data-testid]') as HTMLElement).getByRole('checkbox', { name: 'Reviewed and approved for FrameworkLTC' })
      : review.getByRole('checkbox', { name: /I matched the order and checked/ });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    fireEvent.click(checkbox);
    expect(send.disabled).toBe(false);
    expect(copies().every(button => !button.disabled)).toBe(true);
    fireEvent.change(draft, { target: { value: 'X'.repeat(231) } });
    expect(send.disabled).toBe(true);
    expect(copies().every(button => button.disabled)).toBe(true);
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    expect((draft as HTMLTextAreaElement).value).toBe('X'.repeat(231));
  });
});
