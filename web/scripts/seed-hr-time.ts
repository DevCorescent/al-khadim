/**
 * Seeds time & attendance defaults (idempotent — safe to re-run):
 *   - shifts: "General 9–6 (Mon–Fri)" (default), "Site 7–4 (Mon–Sat)", "Night 10pm–7am (Mon–Sat)"
 *   - UAE leave policies (Federal Decree-Law 33/2021): ANNUAL, SICK, MATERNITY, PATERNITY,
 *     BEREAVEMENT, COMPASSIONATE, STUDY, HAJJ, UNPAID
 *   - public holidays list (SiteConfig `hr.holidays`, fixed-date holidays) when missing
 *   - current-year leave balances for active employees
 *
 *   npx tsx scripts/seed-hr-time.ts
 */
import 'dotenv/config';
import { prisma } from '@/lib/prisma';
import { seedDefaultShifts } from '@/server/hr/shifts';
import { ensureBalances, seedLeavePolicies } from '@/server/hr/leave';
import { seedHolidays } from '@/server/hr/holidays';

(async () => {
  const year = new Date().getFullYear();
  const shifts = await seedDefaultShifts();
  const policies = await seedLeavePolicies();
  const holidays = await seedHolidays([year, year + 1]);
  const balances = await ensureBalances({ year });
  console.log('shifts created:', shifts.created.length ? shifts.created.join(', ') : 'none (already there)');
  console.log('leave policies created:', policies.created.length ? policies.created.join(', ') : 'none (already there)');
  console.log('holidays seeded:', holidays ? 'yes' : 'no (list already exists)');
  console.log('leave balances:', balances);
  await prisma.$disconnect();
  process.exit(0);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
