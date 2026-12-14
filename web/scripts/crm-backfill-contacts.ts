/**
 * Gives every client a primary ClientContact built from its contactPerson / email /
 * phone / altPhone. Idempotent: clients that already have a primary contact are
 * skipped; a client with contacts but none primary gets its oldest one promoted.
 *
 *   npx tsx scripts/crm-backfill-contacts.ts
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const clients = await prisma.client.findMany({
    where: { contacts: { none: { isPrimary: true } } },
    select: { id: true, companyName: true, contactPerson: true, email: true, phone: true, altPhone: true },
  });
  let created = 0, promoted = 0;
  for (const c of clients) {
    const first = await prisma.clientContact.findFirst({ where: { clientId: c.id }, orderBy: { createdAt: 'asc' } });
    if (first) {
      await prisma.clientContact.update({ where: { id: first.id }, data: { isPrimary: true } });
      promoted++;
      continue;
    }
    await prisma.clientContact.create({
      data: {
        clientId: c.id,
        name: c.contactPerson || 'Primary contact',
        email: c.email || null,
        phone: c.phone || null,
        mobile: c.altPhone || null,
        isPrimary: true,
      },
    });
    created++;
  }
  const total = await prisma.client.count();
  console.log(`Clients: ${total}. Missing a primary contact: ${clients.length}. Created: ${created}. Promoted existing: ${promoted}.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
