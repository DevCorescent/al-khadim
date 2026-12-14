// Ported from api/src/routes/roles.js
import { prisma } from '@/lib/prisma';
import { requireStaff } from '../auth';
import { invalidatePermissionCache, requirePermission } from '../permissions';
import { body, handler, json } from '../http';
import { normalizePermissions } from '@/lib/permissionMatrix';

function invalidPermissions(p: any) {
  return p !== undefined && (p === null || typeof p !== 'object');
}

/* ── List all custom roles ── */
export const list = handler(async (req) => {
  await requirePermission(req, 'users', 'view');
  const [roles, counts, systemCounts] = await Promise.all([
    prisma.customRole.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.user.groupBy({ by: ['customRole'], where: { customRole: { not: null } }, _count: { _all: true } }),
    prisma.user.groupBy({ by: ['role'], where: { customRole: null }, _count: { _all: true } }),
  ]);
  const byName = new Map(counts.map((c) => [c.customRole, c._count._all]));
  const res = roles.map((r) => ({ ...r, userCount: byName.get(r.name) ?? 0 }));
  // ?withSystem=1 also returns user counts per system role; other callers keep getting an array.
  const url = new URL(req.url);
  if (url.searchParams.get('withSystem') === '1') {
    return json({ roles: res, system: Object.fromEntries(systemCounts.map((c) => [c.role, c._count._all])) });
  }
  return json(res);
});

/* ── Create custom role ── */
export const create = handler(async (req) => {
  await requireStaff(req, 'SUPER_ADMIN');
  const { name, description, color, permissions } = await body(req);
  if (!name || typeof name !== 'string' || !name.trim()) return json({ error: 'Role name is required' }, 400);
  if (invalidPermissions(permissions)) return json({ error: 'permissions must be an object' }, 400);
  try {
    const role = await prisma.customRole.create({
      data: {
        name: name.trim(),
        description: description ? String(description) : null,
        color: color ? String(color) : '#6366f1',
        permissions: normalizePermissions(permissions || {}),
      },
    });
    return json(role, 201);
  } catch (err: any) {
    if (err.code === 'P2002') return json({ error: 'Role name already exists' }, 409);
    return json({ error: err.message }, 400);
  }
});

/* ── Update custom role ── */
export const update = handler<{ id: string }>(async (req, { params }) => {
  await requireStaff(req, 'SUPER_ADMIN');
  const { name, description, color, permissions } = await body(req);
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return json({ error: 'Role name is required' }, 400);
  }
  if (invalidPermissions(permissions)) return json({ error: 'permissions must be an object' }, 400);

  const existing = await prisma.customRole.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Role not found' }, 404);

  const data: any = {};
  if (name !== undefined) data.name = name.trim();
  if (description !== undefined) data.description = description ? String(description) : null;
  if (color !== undefined && color !== null && color !== '') data.color = String(color);
  if (permissions !== undefined) data.permissions = normalizePermissions(permissions);
  try {
    const renamed = data.name !== undefined && data.name !== existing.name;
    const [role] = await prisma.$transaction([
      prisma.customRole.update({ where: { id: params.id }, data }),
      // Users point at a custom role by name, so a rename carries them along.
      ...(renamed ? [prisma.user.updateMany({ where: { customRole: existing.name }, data: { customRole: data.name } })] : []),
    ]);
    invalidatePermissionCache();
    return json(role);
  } catch (err: any) {
    if (err.code === 'P2002') return json({ error: 'Role name already exists' }, 409);
    if (err.code === 'P2025') return json({ error: 'Role not found' }, 404);
    throw err;
  }
});

/* ── Delete custom role ── */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requireStaff(req, 'SUPER_ADMIN');
  const role = await prisma.customRole.findUnique({ where: { id: params.id } });
  if (!role) return json({ error: 'Role not found' }, 404);
  const inUse = await prisma.user.count({ where: { customRole: role.name } });
  if (inUse) {
    return json({ error: `${inUse} user${inUse === 1 ? ' is' : 's are'} assigned to "${role.name}". Move them to another role first.` }, 409);
  }
  try {
    await prisma.customRole.delete({ where: { id: params.id } });
    invalidatePermissionCache();
    return json({ message: 'Role deleted' });
  } catch {
    return json({ error: 'Role not found' }, 404);
  }
});
