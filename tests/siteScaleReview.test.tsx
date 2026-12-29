import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MultiOrderCards } from '../src/components/MultiOrderCards';
import { SigReviewPanel } from '../src/components/SigReviewPanel';
import { ReviewContext } from '../src/hooks/use-review-session';
import { currentScaleBudget, copyBlockReason, reviewStamp } from '../src/lib/reviewPolicy';
import { estimateScaleExpansion } from '../src/lib/clinical/slidingScaleBudget';
import { AbnormalityBanner } from '../src/components/AbnormalityBanner';
import { FrameworkTransfer } from '../src/components/FrameworkDesktop';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const session = { orders: [], setOrders: vi.fn(), exclusions: [], setExclusions: vi.fn(), policyRevision: 0 };
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('editable shared insulin scale budget', () => {
  it('allows an approved 194-character ordinary preview without changing its parenthesized token', async () => {
    const source = 'Synthetic sliding scale directions';
    const draft = 'C.B.S. QID S.S. ' + 'X'.repeat(160) + ' (QD)';
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<ReviewContext.Provider value={session}><SigReviewPanel source={source} suggestion={draft} draft={draft}
      approved={reviewStamp(source, draft, [])} warnings={[]} onEdit={vi.fn()} onApprove={vi.fn()} /></ReviewContext.Provider>);
    expect(screen.queryByRole('alert')).toBeNull();
    const copy = screen.getByRole('button', { name: 'Copy reviewed SIG' }) as HTMLButtonElement;
    expect(copy.disabled).toBe(false);
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(draft));
  });
  it('counts entered parts together, excludes the unified preview, and follows technician edits', () => {
    const first = 'CBS QID SS 150-200=2U';
    const second = 'PLUS3U QID ' + 'X'.repeat(130);
    const subOrders = [
      { id: 'scale', label: 'Scale', suggestedSig: first, abnormalities: [] },
      { id: 'fixed', label: 'Fixed dose', suggestedSig: second, abnormalities: [] },
    ];
    expect(estimateScaleExpansion(first).length).toBeLessThan(199);
    expect(estimateScaleExpansion(second).length).toBeLessThan(199);
    render(<ReviewContext.Provider value={session}><MultiOrderCards primarySig={`${first} **SPLIT** ${second}`} subOrders={subOrders} /></ReviewContext.Provider>);
    const total = [first, second].map(estimateScaleExpansion).join(' ; ').length;
    expect(screen.getByRole('alert').textContent).toContain(`${total} / 230`);
    expect(screen.queryByText(/Paxit Multi-Order Requirement/)).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: /Draft SIG \(Fixed dose\)/ }), { target: { value: 'PLUS3U QID' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain(`${[first, 'PLUS3U QID'].map(estimateScaleExpansion).join(' ; ').length} / 230`);
    expect((screen.getByRole('textbox', { name: /Draft SIG \(Fixed dose\)/ }) as HTMLTextAreaElement).value).toBe('PLUS3U QID');
  });

  it('blocks an over-budget draft even when an old approval exists', () => {
    const draft = 'C.B.S. QID S.S. 150-200=2U;' + 'X'.repeat(231);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const onCopied = vi.fn();
    render(<ReviewContext.Provider value={session}><SigReviewPanel source="synthetic insulin directions" suggestion={draft} draft={draft} approved={reviewStamp('synthetic insulin directions', draft, [], 0)} warnings={[]} onEdit={vi.fn()} onApprove={vi.fn()} onCopied={onCopied} /></ReviewContext.Provider>);
    expect(screen.getByRole('alert').textContent).toContain('230-character budget');
    const copy = screen.getByRole('button', { name: 'Copy reviewed SIG' });
    expect((copy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(copy);
    expect(writeText).not.toHaveBeenCalled();
    expect(onCopied).not.toHaveBeenCalled();
  });

  it('clears the live warning on edits, requires re-review, and re-blocks a later long draft', async () => {
    const source = 'Use insulin according to sliding scale four times daily.';
    const long = 'C.B.S. QID S.S. 150-200=2U;' + 'X'.repeat(231);
    const short = 'C.B.S. QID S.S. 150-200=2U';
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    function Review() {
      const [draft, setDraft] = useState(long);
      const [approved, setApproved] = useState<string>();
      return <SigReviewPanel source={source} suggestion={long} draft={draft} approved={approved} warnings={[]}
        onEdit={text => { setDraft(text); setApproved(undefined); }} onApprove={setApproved} />;
    }
    render(<ReviewContext.Provider value={session}><Review /></ReviewContext.Provider>);
    const copy = screen.getByRole('button', { name: 'Copy reviewed SIG' }) as HTMLButtonElement;
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    const draft = screen.getByLabelText('Final SIG · editable, uppercase');
    expect(copy.disabled).toBe(true);
    expect(checkbox.disabled).toBe(true);
    fireEvent.change(draft, { target: { value: short } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(checkbox.checked).toBe(false);
    expect(checkbox.disabled).toBe(false);
    expect(copy.disabled).toBe(true);
    fireEvent.click(checkbox);
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(short));
    fireEvent.change(draft, { target: { value: 'X'.repeat(231) } });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(checkbox.checked).toBe(false);
    expect(copy.disabled).toBe(true);
    expect((draft as HTMLTextAreaElement).value).toBe('X'.repeat(231));
  });

  it('blocks every split part until the current combined group fits and the changed part is re-reviewed', async () => {
    const first = 'CBS QID SS 150-200=2U';
    const second = 'PLUS3U QID ' + 'X'.repeat(130);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const subOrders = [
      { id: 'scale', label: 'Scale', suggestedSig: first, abnormalities: [] },
      { id: 'fixed', label: 'Fixed dose', suggestedSig: second, abnormalities: [] },
    ];
    render(<ReviewContext.Provider value={session}><MultiOrderCards subOrders={subOrders}
      initialApprovals={{ scale: reviewStamp(first, first, []), fixed: reviewStamp(second, second, []) }} /></ReviewContext.Provider>);
    const copies = screen.getAllByRole('button', { name: /Copy Reviewed SIG/ }) as HTMLButtonElement[];
    expect(copies.every(button => button.disabled)).toBe(true);
    fireEvent.click(copies[0]);
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Draft SIG (Fixed dose) · editable, uppercase'), { target: { value: 'PLUS3U QID' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(copies[0].disabled).toBe(false);
    expect(copies[1].disabled).toBe(true);
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    fireEvent.click(copies[1]);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('PLUS3U QID'));
  });

  it('replaces only the stale initial length warning and retains other clinical findings', () => {
    render(<AbnormalityBanner liveScaleBudget findings={[
      { id: 'sliding_scale_budget_exceeded', tier: 'uncorrected_gap', title: 'Stale length', message: 'Stale count' },
      { id: 'retained_qualifier', tier: 'uncorrected_gap', title: 'Review hold instruction', message: 'Keep the original qualifier.' },
      { id: 'sliding_scale_concessions', tier: 'applied_correction', title: 'Concessions applied', message: 'Review Framework Preview Sig.' },
    ]} />);
    expect(screen.queryByText(/Stale length/)).toBeNull();
    expect(screen.getByText('Keep the original qualifier.')).toBeTruthy();
    expect(screen.getByText('Review Framework Preview Sig.')).toBeTruthy();
  });

  it('uses the live group gate at direct Send as well as Copy and recovers after reapproval', () => {
    const source = 'Inject insulin according to sliding scale';
    const long = 'X'.repeat(231);
    const short = 'C.B.S. QID S.S. 150-200=2U';
    const detected = { ok: true as const, token: 'synthetic-scope', pon: 'SYNTHETIC-PON', fields: { sig: { label: 'Synthetic SIG' } } };
    const block = (draft: string, approved?: string) => copyBlockReason(source, draft, [], approved, false, 0, currentScaleBudget(source, '', [], [draft]));
    const transfer = (draft: string, approved?: string) => <FrameworkTransfer detected={detected} pon="SYNTHETIC-PON" sig={draft} times={[]}
      blocked={block(draft, approved)} onDetected={vi.fn()} />;
    const rendered = render(transfer(long, reviewStamp(source, long, [])));
    fireEvent.click(screen.getByRole('switch', { name: /I matched/ }));
    expect((screen.getByRole('button', { name: 'Send approved SIG to Framework' }) as HTMLButtonElement).disabled).toBe(true);
    rendered.rerender(transfer(short));
    expect((screen.getByRole('button', { name: 'Send approved SIG to Framework' }) as HTMLButtonElement).disabled).toBe(true);
    rendered.rerender(transfer(short, reviewStamp(source, short, [])));
    expect((screen.getByRole('button', { name: 'Send approved SIG to Framework' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

it('shows a preview reminder without rejecting a technician-confirmed 229-character estimate', () => {
  const draft = 'CBS QID SS 150-200=2U ' + 'X'.repeat(130);
  expect(estimateScaleExpansion(draft)).toHaveLength(229);
  render(<ReviewContext.Provider value={session}><SigReviewPanel source="Synthetic sliding scale" suggestion={draft} draft={draft}
    warnings={[]} onEdit={vi.fn()} onApprove={vi.fn()} /></ReviewContext.Provider>);
  expect(screen.getByText(/Above the previous 199-character estimate/)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(false);
});

it('keeps independent scales editable and shortens only the card the technician selects', () => {
  const first = 'CBS AC SS 110-159=1U;160+=2U ' + 'X'.repeat(135);
  const second = 'CBS QHS SS 110-159=0U;160+=1U';
  const subOrders = [first, second].map((suggestedSig, i) => ({ id: String(i), label: 'Scale ' + i, suggestedSig, abnormalities: [] }));
  const onDraftChange = vi.fn();
  render(<ReviewContext.Provider value={session}><MultiOrderCards primarySig={first + ' **SPLIT** ' + second}
    onDraftChange={onDraftChange} subOrders={subOrders} /></ReviewContext.Provider>);
  expect(screen.getByText(/Separate sliding scales/)).toBeTruthy();
  const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
  expect(boxes.map(box => box.disabled)).toEqual([true, false]);
  fireEvent.click(screen.getByText('Preview shorter wording'));
  expect(onDraftChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Use shorter wording for this order'));
  expect(onDraftChange).toHaveBeenCalledWith('0', first.replace(' SS ', ' S.S. '));
  expect(boxes.map(box => box.disabled)).toEqual([false, false]);
  const fields = screen.getAllByRole('textbox') as HTMLTextAreaElement[];
  fireEvent.change(fields[0], { target: { value: 'X'.repeat(231) } });
  expect(boxes.map(box => box.disabled)).toEqual([true, false]);
  expect(fields[1].value).toBe(second);
});
