import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewSession } from '../src/components/ReviewSession';
import { useReviewSession } from '../src/hooks/use-review-session';
import type { StoredQueueOrder } from '../src/lib/citrixStorage';

const storage = vi.hoisted(() => ({
  connect: undefined as (() => Promise<void> | void) | undefined,
  readQueue: vi.fn(),
  readPreferences: vi.fn(async () => ({ version: 1, drugCodeOverrides: {}, defaultAdminTimes: {} })),
  writeQueue: vi.fn(async () => {}),
  writePreferences: vi.fn(async () => {}),
}));
vi.mock('../src/lib/citrixStorage', () => ({
  getCitrixStorageAdapter: () => ({
    ...storage,
    onDirectoryConnected: (callback: () => Promise<void>) => {
      storage.connect = callback;
      return () => { storage.connect = undefined; };
    },
  }),
}));

function QueueState() {
  const { ready, orders } = useReviewSession();
  return <output aria-label="Queue state">{ready ? JSON.stringify(orders[0]) : 'loading'}</output>;
}

const base: StoredQueueOrder = {
  id: 'fixture-order', pon: 'FIXTURE-PON', facility: 'FIXTURE-SITE', patientRef: 'FIXTURE-01',
  drugName: 'Fixture product', rawProse: 'Take one tablet daily', suggestedSig: 'FIXTURE SIG',
  draftSig: 'FOLDER DRAFT', revision: 2, isReviewed: false, status: 'pending',
};
const reviewed: StoredQueueOrder = {
  ...base, draftSig: 'LOCAL DRAFT', approved: 'local-single', copied: 'local-single',
  subOrderDrafts: { first: 'LOCAL SPLIT DRAFT' },
  subOrderApprovals: { first: 'local-split' }, subOrderCopied: { first: 'local-split' },
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

async function reconnect(local: StoredQueueOrder, remote: StoredQueueOrder) {
  storage.readQueue.mockImplementation(async (options?: { bypassPending?: boolean }) => [options?.bypassPending ? remote : local]);
  render(<ReviewSession><QueueState /></ReviewSession>);
  await screen.findByText(/"draft":"LOCAL DRAFT"/);
  await act(async () => { await storage.connect?.(); });
  return JSON.parse(screen.getByLabelText('Queue state').textContent!);
}

it('preserves the same-revision folder hold and local drafts without restoring invalidated approvals', async () => {
  const order = await reconnect(reviewed, { ...base, intakeHold: 'Conflicting source' });
  expect(order).toMatchObject({ intakeHold: 'Conflicting source', draft: 'LOCAL DRAFT', subOrderDrafts: { first: 'LOCAL SPLIT DRAFT' } });
  for (const key of ['approved', 'copied', 'subOrderApprovals', 'subOrderCopied']) expect(order[key]).toBeUndefined();
});

it('preserves an unconflicted local review across reconnect', async () => {
  const order = await reconnect(reviewed, base);
  expect(order).toMatchObject({ draft: 'LOCAL DRAFT', approved: 'local-single', subOrderApprovals: { first: 'local-split' } });
});

it('keeps a locally recorded hold when an older copy of the same revision is reconnected', async () => {
  const order = await reconnect({ ...reviewed, intakeHold: 'Local investigation' }, base);
  expect(order).toMatchObject({ intakeHold: 'Local investigation', draft: 'LOCAL DRAFT' });
  expect(order.approved).toBeUndefined();
});

it('clears stale review when a CancelRx notice arrives through the folder', async () => {
  const order = await reconnect(reviewed, { ...base, cancelRxReceived: true });
  expect(order).toMatchObject({ cancelRxReceived: true, draft: 'LOCAL DRAFT' });
  expect(order.approved).toBeUndefined();
  expect(order.subOrderApprovals).toBeUndefined();
});

it('holds conflicting source data stored under the same revision', async () => {
  const order = await reconnect(reviewed, { ...base, rawProse: 'Different fixture directions' });
  expect(order.intakeHold).toMatch(/different source data/);
  expect(order.approved).toBeUndefined();
});

it('does not carry a hold from an older revision into a newer reviewed source', async () => {
  const order = await reconnect(reviewed, { ...base, revision: 1, intakeHold: 'Resolved by source revision' });
  expect(order).toMatchObject({ revision: 2, draft: 'LOCAL DRAFT', approved: 'local-single' });
  expect(order.intakeHold).toBeUndefined();
});
