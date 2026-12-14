/**
 * Background mail worker, started from src/instrumentation.ts.
 *  - every 5 s: due outbox rows (undo-send / scheduled send);
 *  - every 15 s: accounts whose last sync is older than `syncIntervalSec` (default 90 s)
 *    are synced, at most MAX_IMAP (3) connections at once across the process;
 *  - every 10 min: expired snoozes cleared, stale compose uploads removed.
 * Accounts with provider "demo", or status error / paused, are never synced.
 * Timers live on globalThis so hot reloads don't start a second worker.
 */
import { prisma } from '@/lib/prisma';
import { runAsSystem } from '../audit/logger';
import { MAX_IMAP } from './connection';
import { cleanupStaleUploads, processOutbox } from './outbox';
import { wakeSnoozed } from './service';
import { loadMailSettings } from './settings';
import { isSyncing, syncAccount } from './sync';

const g = globalThis as unknown as { __akMailWorker?: { timers: NodeJS.Timeout[]; syncBusy: boolean } };

export async function syncDueAccounts(): Promise<number> {
  const s = await loadMailSettings();
  const cutoff = new Date(Date.now() - s.syncIntervalSec * 1000);
  const due = await prisma.mailAccount.findMany({
    where: { status: 'active', provider: { not: 'demo' }, OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: cutoff } }] },
    orderBy: { lastSyncAt: { sort: 'asc', nulls: 'first' } },
    select: { id: true },
    take: 50,
  });
  const queue = due.map((a) => a.id).filter((id) => !isSyncing(id));
  let i = 0;
  const lane = async () => {
    while (i < queue.length) await syncAccount(queue[i++]).catch(() => {});
  };
  await Promise.all(Array.from({ length: Math.min(MAX_IMAP, queue.length) }, lane));
  return queue.length;
}

export function startMailWorker(): void {
  if (g.__akMailWorker) return;
  if (process.env.MAIL_WORKER === 'off') return;
  const state = { timers: [] as NodeJS.Timeout[], syncBusy: false };
  g.__akMailWorker = state;

  const outbox = setInterval(() => {
    runAsSystem('mail-outbox', processOutbox, { module: 'mail', describe: (n) => (n > 0 ? `Mail outbox processed ${n} message${n === 1 ? '' : 's'}` : null) })
      .catch((e) => console.error('[mail] outbox:', e?.message));
  }, 5_000);

  const sync = setInterval(() => {
    if (state.syncBusy) return;
    state.syncBusy = true;
    runAsSystem('mail-sync', syncDueAccounts, { module: 'mail', describe: () => null })
      .catch((e) => console.error('[mail] sync:', e?.message))
      .finally(() => { state.syncBusy = false; });
  }, 15_000);

  const housekeeping = setInterval(() => {
    wakeSnoozed().catch(() => {});
    cleanupStaleUploads().catch(() => {});
  }, 10 * 60_000);

  for (const t of [outbox, sync, housekeeping]) { t.unref?.(); state.timers.push(t); }
  console.log('[mail] worker started (outbox every 5s, sync check every 15s)');
}
