/**
 * Client contacts helpers. A client has at most one primary contact (mirrored onto
 * Client.contactPerson/email/phone for older screens and invoices) and at most one
 * billing contact.
 */
import { prisma } from '@/lib/prisma';

type Tx = Pick<typeof prisma, 'client' | 'clientContact'>;

/** Copies the primary contact's name / email / phone onto the client row. */
export async function syncPrimaryToClient(clientId: string, db: Tx = prisma) {
  const primary = await db.clientContact.findFirst({ where: { clientId, isPrimary: true } });
  if (!primary) return;
  const data: any = { contactPerson: primary.name };
  if (primary.email) data.email = primary.email;
  const phone = primary.phone || primary.mobile;
  if (phone) data.phone = phone;
  await db.client.update({ where: { id: clientId }, data });
}

/**
 * Creates the primary contact from the client's own contact fields when the client
 * has none. Idempotent: returns the existing primary contact if there is one.
 */
export async function ensurePrimaryContact(
  client: { id: string; contactPerson: string; email: string; phone: string; altPhone?: string | null },
  db: Tx = prisma,
) {
  const existing = await db.clientContact.findFirst({ where: { clientId: client.id, isPrimary: true } });
  if (existing) return { contact: existing, created: false };
  // A client may have contacts but none flagged primary: promote the oldest one.
  const first = await db.clientContact.findFirst({ where: { clientId: client.id }, orderBy: { createdAt: 'asc' } });
  if (first) {
    const contact = await db.clientContact.update({ where: { id: first.id }, data: { isPrimary: true } });
    return { contact, created: false };
  }
  const contact = await db.clientContact.create({
    data: {
      clientId: client.id,
      name: client.contactPerson || 'Primary contact',
      email: client.email || null,
      phone: client.phone || null,
      mobile: client.altPhone || null,
      isPrimary: true,
    },
  });
  return { contact, created: true };
}

/**
 * When the client's own contact fields are edited (client form), keep the primary
 * contact in step so the two never drift apart.
 */
export async function pushClientFieldsToPrimary(clientId: string, data: { contactPerson?: string; email?: string; phone?: string }) {
  const patch: any = {};
  if (data.contactPerson !== undefined) patch.name = data.contactPerson;
  if (data.email !== undefined) patch.email = data.email;
  if (data.phone !== undefined) patch.phone = data.phone;
  if (!Object.keys(patch).length) return;
  await prisma.clientContact.updateMany({ where: { clientId, isPrimary: true }, data: patch });
}
