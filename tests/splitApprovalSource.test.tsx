import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OrderQueueView } from '../src/components/OrderQueueView';
import { ReviewContext } from '../src/hooks/use-review-session';
import * as clinical from '../src/lib/clinical/clinicalEngine';
import { ingestScriptEvents } from '../src/lib/iguana/intake';
import { parseScriptLog } from '../src/lib/iguana/payload';
import { newRx } from './iguanaFixtures';

vi.mock('../src/components/IguanaConnectorPanel', () => ({ IguanaConnectorPanel: () => null }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('requires fresh split review after same-revision diagnosis enrichment even when the visible SIGs are unchanged', () => {
  const incoming = parseScriptLog({ payload: newRx({ primaryDiagnosis: 'Fixture indication' }) }, vi.fn())[0];
  const legacy = { ...incoming, metadata: { ...incoming.metadata, primaryDiagnosisDescription: undefined } };
  const baseline = clinical.translateClinicalSig({
    id: 'fixture-order', pon: incoming.pon!, drugName: incoming.drug!, rawProse: incoming.directions!,
  });
  vi.spyOn(clinical, 'getCachedClinicalSig').mockReturnValue({
    ...baseline, subOrders: [
      { id: 'first', label: 'First', suggestedSig: 'FIXTURE FIRST', abnormalities: [] },
      { id: 'second', label: 'Second', suggestedSig: 'FIXTURE SECOND', abnormalities: [] },
    ],
  });
  const suggest = () => baseline.primarySig;
  const original = ingestScriptEvents([], [legacy], suggest, vi.fn()).orders;
  expect(ingestScriptEvents(original, [incoming], suggest, vi.fn()).orders[0]).toMatchObject({
    revision: original[0].revision, iguana: { primaryDiagnosisDescription: 'Fixture indication' },
  });

  function Harness() {
    const [orders, setOrders] = useState(original);
    return <ReviewContext.Provider value={{ orders, setOrders, ready: true, exclusions: [], policyRevision: 0, setExclusions: vi.fn() }}>
      <button onClick={() => setOrders(current => ingestScriptEvents(current, [incoming], suggest, vi.fn()).orders)}>Replay enriched source</button>
      <OrderQueueView />
    </ReviewContext.Provider>;
  }

  render(<Harness />);
  fireEvent.click(screen.getByText(incoming.pon!));
  const card = () => within(screen.getByTestId('sub-order-card-first'));
  fireEvent.change(card().getByRole('textbox', { name: /Draft SIG/ }), { target: { value: 'TECHNICIAN DRAFT' } });
  fireEvent.click(card().getByRole('checkbox', { name: 'Reviewed and approved for FrameworkLTC' }));
  expect((card().getByRole('button', { name: /Copy reviewed SIG/i }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Replay enriched source' }));
  expect((card().getByRole('textbox', { name: /Draft SIG/ }) as HTMLTextAreaElement).value).toBe('TECHNICIAN DRAFT');
  expect((card().getByRole('checkbox', { name: 'Reviewed and approved for FrameworkLTC' }) as HTMLInputElement).checked).toBe(false);
  expect((card().getByRole('button', { name: /Copy reviewed SIG/i }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(card().getByRole('checkbox', { name: 'Reviewed and approved for FrameworkLTC' }));
  expect((card().getByRole('button', { name: /Copy reviewed SIG/i }) as HTMLButtonElement).disabled).toBe(false);
});
