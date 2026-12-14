// Client contacts: /api/clients/:id/contacts[/:contactId]
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, HttpError, json } from '../http';
import { pickFields } from '../validate';
import { isEmail, isPhone } from './auth.controller';
import { syncPrimaryToClient } from '../crm/contacts';

const FIELDS = ['name', 'designation', 'department', 'email', 'phone', 'mobile', 'linkedin', 'isPrimary', 'isBilling', 'isDecisionMaker', 'notes'];
const BOOLS = ['isPrimary', 'isBilling', 'isDecisionMaker'];

function contactData(raw: any, partial: boolean) {
  const data: any = pickFields(raw, FIELDS);
  for (const [k, v] of Object.entries(data)) {
    if (BOOLS.includes(k)) data[k] = v === true || v === 'true';
    else { const s = v === null ? '' : String(v).trim(); data[k] = s === '' ? null : s; }
  }
  if ((!partial || 'name' in data) && !data.name) throw new HttpError(400, 'Contact name is required');
  if (data.email && !isEmail(data.email)) throw new HttpError(400, 'Enter a valid email address');
  for (const k of ['phone', 'mobile']) {
    if (data[k] && !isPhone(data[k])) throw new HttpError(400, `Enter a valid ${k} number (7 to 15 digits, optionally starting with +)`);
  }
  if (data.isPrimary === false) delete data.isPrimary; // a primary is replaced by promoting another, not unset
  return data;
}

const ORDER = [{ isPrimary: 'desc' as const }, { isDecisionMaker: 'desc' as const }, { name: 'asc' as const }];

export const list = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'view');
  const contacts = await prisma.clientContact.findMany({
    where: { clientId: params.id },
    orderBy: ORDER,
    include: { _count: { select: { deals: true, tasks: true } } },
  });
  return json(contacts);
});

/** Writes a contact, keeping "one primary / one billing" and the client mirror in step. */
async function save(clientId: string, data: any, contactId?: string) {
  return prisma.$transaction(async (tx) => {
    if (data.isPrimary) await tx.clientContact.updateMany({ where: { clientId, isPrimary: true, ...(contactId && { id: { not: contactId } }) }, data: { isPrimary: false } });
    if (data.isBilling) await tx.clientContact.updateMany({ where: { clientId, isBilling: true, ...(contactId && { id: { not: contactId } }) }, data: { isBilling: false } });
    // The first contact of a client is always the primary one.
    if (!contactId && !data.isPrimary && !(await tx.clientContact.count({ where: { clientId, isPrimary: true } }))) data.isPrimary = true;
    const contact = contactId
      ? await tx.clientContact.update({ where: { id: contactId }, data })
      : await tx.clientContact.create({ data: { ...data, clientId } });
    if (contact.isPrimary) await syncPrimaryToClient(clientId, tx as any);
    return contact;
  });
}

export const create = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'edit', ['clients', 'create']);
  const client = await prisma.client.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!client) throw new HttpError(404, 'Client not found');
  const data = contactData(await body(req), false);
  return json(await save(params.id, data), 201);
});

export const update = handler<{ id: string; contactId: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'edit');
  const existing = await prisma.clientContact.findFirst({ where: { id: params.contactId, clientId: params.id } });
  if (!existing) throw new HttpError(404, 'Contact not found');
  const data = contactData(await body(req), true);
  return json(await save(params.id, data, existing.id));
});

export const remove = handler<{ id: string; contactId: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'edit', ['clients', 'delete']);
  const existing = await prisma.clientContact.findFirst({ where: { id: params.contactId, clientId: params.id } });
  if (!existing) throw new HttpError(404, 'Contact not found');
  if (existing.isPrimary) {
    const others = await prisma.clientContact.count({ where: { clientId: params.id, id: { not: existing.id } } });
    if (others) throw new HttpError(400, 'Make another contact primary before deleting the primary contact');
    throw new HttpError(400, 'A client needs at least one contact. Edit this contact instead.');
  }
  await prisma.clientContact.delete({ where: { id: existing.id } });
  return json({ message: 'Contact deleted' });
});
