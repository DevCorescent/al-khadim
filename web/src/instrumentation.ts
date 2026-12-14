// Runs once when the Next.js server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Fail fast with a clear message when required env vars are missing or unsafe
    // (skipped while `next build` collects pages — the build runs without secrets).
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      const { validateEnv } = await import('./server/env');
      validateEnv();
    }
    const { startEmailScheduler } = await import('./server/scheduler/emailScheduler');
    startEmailScheduler();
    // Audit log retention cleanup + periodic flush (src/server/audit/maintenance.ts).
    const { startAuditMaintenance } = await import('./server/audit/maintenance');
    startAuditMaintenance();
    // Personal mailboxes: outbox (undo/schedule send) + IMAP sync (src/server/mail/worker.ts).
    const { startMailWorker } = await import('./server/mail/worker');
    startMailWorker();
  }
}
