/**
 * Builds / rebuilds the general ledger from existing business data. Idempotent.
 *
 *   npx tsx scripts/accounting-backfill.ts               # respects the accounting lock date
 *   npx tsx scripts/accounting-backfill.ts --ignore-lock # also re-posts locked periods
 *
 * See src/server/accounting/rebuild.ts for what it does.
 */
import 'dotenv/config';

async function main() {
  const { rebuildLedger } = await import('../src/server/accounting/rebuild');
  const { prisma } = await import('../src/lib/prisma');
  const result = await rebuildLedger({ ignoreLock: process.argv.includes('--ignore-lock') });
  console.log(JSON.stringify(result, null, 2));
  await prisma.$disconnect();
  if (result.errors.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
