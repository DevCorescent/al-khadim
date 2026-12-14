// Ported from api/src/routes/emailGroups.js
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, json, query } from '../http';
import { pagination, pickFields } from '../validate';
import { RESOLVERS, resolveAudienceForSend, countAudience, previewAudience } from '../utils/audienceQuery';
import { Prisma } from '@/generated/prisma/client';

const WRITABLE_FIELDS = ['name', 'description', 'isDynamic', 'recipientType', 'filters'] as const;

/**
 * Dynamic-segment fields: a dynamic group stores recipientType + filters and is
 * resolved at send time (members are never snapshotted). Returns the data to
 * persist, or an error string.
 */
function dynamicData(fields: Record<string, any>, existing?: { isDynamic: boolean; recipientType: string | null; filters: any }) {
  const isDynamic = fields.isDynamic !== undefined ? !!fields.isDynamic : !!existing?.isDynamic;
  if (!isDynamic) {
    return fields.isDynamic === false ? { data: { isDynamic: false, recipientType: null, filters: Prisma.DbNull } } : { data: {} };
  }
  const recipientType = fields.recipientType !== undefined ? fields.recipientType : existing?.recipientType;
  const filters = fields.filters !== undefined ? fields.filters : existing?.filters;
  if (!recipientType || !RESOLVERS[recipientType]) return { error: 'A dynamic group needs a valid recipientType' };
  if (filters != null && (typeof filters !== 'object' || Array.isArray(filters))) return { error: 'filters must be an object' };
  return { data: { isDynamic: true, recipientType, filters: filters || {} } };
}

function checkGroupFields(data: Record<string, any>) {
  if (data.name !== undefined && data.name !== null && typeof data.name !== 'string') return 'name must be a string';
  if (data.description !== undefined && data.description !== null && typeof data.description !== 'string') {
    return 'description must be a string';
  }
  return null;
}

/* ── List groups + member counts ── */
export const list = handler(async (req) => {
  await requirePermission(req, 'emails', 'view');
  const groups = await prisma.emailGroup.findMany({
    include: { _count: { select: { members: true } } },
    orderBy: { updatedAt: 'desc' },
  });
  return json(
    await Promise.all(groups.map(async (g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      isDynamic: g.isDynamic,
      recipientType: g.recipientType,
      filters: g.filters,
      memberCount: g.isDynamic && g.recipientType
        ? await countAudience(g.recipientType, (g.filters as any) || {}).catch(() => 0)
        : g._count.members,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    })))
  );
});

/* ── Group detail + paginated members (?page=&limit=&search=) ── */
export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'view');
  const group = await prisma.emailGroup.findUnique({ where: { id: params.id } });
  if (!group) return json({ error: 'Group not found' }, 404);

  const q = query(req);
  const { search } = q;
  const { page, limit, skip } = pagination(q, { defaultLimit: 20 });

  if (group.isDynamic && group.recipientType) {
    // Live members of the segment (search narrows the preview only).
    const filters: any = { ...((group.filters as any) || {}) };
    if (search) filters.search = String(search);
    const preview = await previewAudience(group.recipientType, filters, { page, limit });
    return json({
      id: group.id, name: group.name, description: group.description,
      isDynamic: true, recipientType: group.recipientType, filters: group.filters,
      createdAt: group.createdAt, updatedAt: group.updatedAt,
      members: {
        data: preview.sample.map((m) => ({ id: m.id, recipientType: group.recipientType, recipientId: m.id, name: m.name, email: m.email, addedAt: null })),
        total: preview.total, page, limit,
      },
    });
  }

  const where: any = { groupId: group.id };
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }
  const [total, members] = await Promise.all([
    prisma.emailGroupMember.count({ where }),
    prisma.emailGroupMember.findMany({
      where,
      skip,
      take: limit,
      orderBy: { addedAt: 'desc' },
    }),
  ]);

  return json({
    id: group.id,
    name: group.name,
    description: group.description,
    isDynamic: false,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    members: {
      data: members.map((m) => ({
        id: m.id,
        recipientType: m.recipientType,
        recipientId: m.recipientId,
        name: m.name,
        email: m.email,
        addedAt: m.addedAt,
      })),
      total,
      page,
      limit,
    },
  });
});

/* ── Create group ── */
export const create = handler(async (req) => {
  const user = await requirePermission(req, 'emails', 'create');
  const fields: Record<string, any> = pickFields((await body(req)) || {}, WRITABLE_FIELDS);
  const invalid = checkGroupFields(fields);
  if (invalid) return json({ error: invalid }, 400);
  const { name, description } = fields;
  if (!name || !name.trim()) return json({ error: 'name is required' }, 400);
  const dyn = dynamicData(fields);
  if (dyn.error) return json({ error: dyn.error }, 400);

  const existing = await prisma.emailGroup.findUnique({ where: { name: name.trim() } });
  if (existing) return json({ error: `A group named "${name.trim()}" already exists` }, 400);

  try {
    const group = await prisma.emailGroup.create({
      data: {
        name: name.trim(),
        description: description || null,
        createdBy: user.id,
        ...(dyn.data as any),
      },
    });
    return json(group, 201);
  } catch (err: any) {
    if (err.code === 'P2002') {
      return json({ error: `A group named "${name.trim()}" already exists` }, 400);
    }
    return json({ error: err.message }, 400);
  }
});

/* ── Update group (rename/description) ── */
export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'edit');
  const existing = await prisma.emailGroup.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Group not found' }, 404);

  const fields: Record<string, any> = pickFields((await body(req)) || {}, WRITABLE_FIELDS);
  const invalid = checkGroupFields(fields);
  if (invalid) return json({ error: invalid }, 400);
  const { name, description } = fields;
  if (name !== undefined && (name === null || !name.trim())) {
    return json({ error: 'name cannot be blank' }, 400);
  }
  if (name !== undefined && name.trim() !== existing.name) {
    const nameTaken = await prisma.emailGroup.findUnique({ where: { name: name.trim() } });
    if (nameTaken) return json({ error: `A group named "${name.trim()}" already exists` }, 400);
  }

  const dyn = dynamicData(fields, existing as any);
  if (dyn.error) return json({ error: dyn.error }, 400);
  const data: any = { ...(dyn.data as any) };
  if (name !== undefined) data.name = name.trim();
  if (description !== undefined) data.description = description || null;

  try {
    const group = await prisma.emailGroup.update({ where: { id: params.id }, data });
    return json(group);
  } catch (err: any) {
    if (err.code === 'P2002') {
      return json({ error: `A group named "${name?.trim()}" already exists` }, 400);
    }
    return json({ error: err.message }, 400);
  }
});

/* ── Delete group (members cascade) ── */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'delete');
  const existing = await prisma.emailGroup.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Group not found' }, 404);
  await prisma.emailGroup.delete({ where: { id: params.id } });
  return json({ message: 'Group deleted' });
});

/* ── Add members — direct snapshot rows, or bulk-add everyone matching a filter ── */
export const addMembers = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'edit');
  const existing = await prisma.emailGroup.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Group not found' }, 404);
  if (existing.isDynamic) return json({ error: 'This is a dynamic segment — edit its filters instead of adding members' }, 400);

  const { members, recipientType, filters } = (await body(req)) || {};

  let rows: any[] = [];
  try {
    if (Array.isArray(members)) {
      rows = members
        .filter((m: any) => m && RESOLVERS[m.recipientType] && m.recipientId && m.name && m.email
          && typeof m.name === 'string' && typeof m.email === 'string')
        .map((m: any) => ({
          recipientType: m.recipientType,
          recipientId: String(m.recipientId),
          name: m.name,
          email: m.email,
        }));
    } else if (recipientType) {
      if (!RESOLVERS[recipientType]) return json({ error: `Unknown recipient type "${recipientType}"` }, 400);
      const audience: any[] = await resolveAudienceForSend(recipientType, filters || {});
      rows = audience.map((r) => ({
        recipientType,
        recipientId: r.id,
        name: r.name,
        email: r.email,
      }));
    } else {
      return json({ error: 'Provide either members[] or {recipientType, filters}' }, 400);
    }
  } catch (err: any) {
    return json({ error: err.message }, err.status || 400);
  }

  if (rows.length === 0) {
    return json({ added: 0 });
  }

  const result = await prisma.emailGroupMember.createMany({
    data: rows.map((r) => ({
      groupId: params.id,
      recipientType: r.recipientType,
      recipientId: r.recipientId,
      name: r.name,
      email: r.email,
    })),
    skipDuplicates: true,
  });
  return json({ added: result.count });
});

/* ── Remove one member (scoped to this group) ── */
export const removeMember = handler<{ id: string; memberId: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'edit');
  const member = await prisma.emailGroupMember.findUnique({ where: { id: params.memberId } });
  if (!member || member.groupId !== params.id) {
    return json({ error: 'Member not found in this group' }, 404);
  }
  await prisma.emailGroupMember.delete({ where: { id: params.memberId } });
  return json({ message: 'Member removed' });
});
