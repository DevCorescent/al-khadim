/**
 * Role-based access control for staff users.
 *
 * Permissions are `{ [module]: action[] }`, the same shape the Roles & Permissions
 * page (src/app/admin/users/roles/page.tsx) edits. A user's effective permissions are,
 * in order of precedence:
 *   1. SUPER_ADMIN → everything
 *   2. the user's own `permissions` JSON (set per user)
 *   3. the permissions of their custom role (`customRole` = CustomRole.name)
 *   4. the preset for their system role (ROLE_PRESETS, src/lib/permissionMatrix.ts)
 */
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { User } from '@/generated/prisma/client';
import { requireStaff, invalidateStaffCache } from './auth';
import { HttpError } from './http';
import { MODULES, ROLE_PRESETS, allPermissions, grantLabel, permissionsMissing, type Permissions } from '@/lib/permissionMatrix';

// The module/action matrix and role presets live in src/lib/permissionMatrix.ts so the
// Roles & Permissions page and the admin nav use exactly the same data.
export { MODULES, ROLE_PRESETS };
export type { Permissions };

const all = allPermissions;

function isPermissions(value: unknown): value is Permissions {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value as object).every((v) => Array.isArray(v));
}

// ── Custom role cache ───────────────────────────────────────────────────────
// Permission checks used to look the custom role up in the database on every single
// check (global search and the dashboard make 11–13 checks per request). Roles change
// rarely, so their permissions are cached by name for ROLE_TTL_MS; roles.controller and
// users.controller call `invalidatePermissionCache()` after every change.
const ROLE_TTL_MS = 60_000;
// Shared across route bundles via globalThis (see the staff cache in ../auth.ts).
const globalForRoles = globalThis as unknown as { __akRoleCache?: Map<string, { at: number; perms: Promise<Permissions | null> }> };
const roleCache = globalForRoles.__akRoleCache ?? (globalForRoles.__akRoleCache = new Map());

function customRolePermissions(name: string): Promise<Permissions | null> {
  const now = Date.now();
  const hit = roleCache.get(name);
  if (hit && now - hit.at < ROLE_TTL_MS) return hit.perms;
  const perms = prisma.customRole.findUnique({ where: { name }, select: { permissions: true } })
    .then(role => (role && isPermissions(role.permissions) ? role.permissions : null));
  roleCache.set(name, { at: now, perms });
  perms.catch(() => roleCache.delete(name));
  return perms;
}

/** Forget cached custom-role permissions and staff users (call after role/user changes). */
export function invalidatePermissionCache() {
  roleCache.clear();
  invalidateStaffCache();
}

/** Effective permissions for a staff user (see precedence at the top of the file). */
export async function effectivePermissions(user: Pick<User, 'role' | 'customRole' | 'permissions'>): Promise<Permissions> {
  if (user.role === 'SUPER_ADMIN') return all();
  if (isPermissions(user.permissions) && Object.keys(user.permissions).length) return user.permissions;
  if (user.customRole) {
    const perms = await customRolePermissions(user.customRole);
    if (perms) return perms;
  }
  return ROLE_PRESETS[user.role] || {};
}

export async function hasPermission(
  user: Pick<User, 'role' | 'customRole' | 'permissions'>,
  module: string,
  action: string,
): Promise<boolean> {
  if (user.role === 'SUPER_ADMIN') return true;
  const perms = await effectivePermissions(user);
  return !!perms[module]?.includes(action);
}

/**
 * Staff guard with a permission check: authenticates like `requireStaff` and then
 * requires `action` on `module` (403 "Insufficient permissions" otherwise).
 * Pass several [module, action] pairs to allow access when ANY of them is granted.
 */
export async function requirePermission(
  req: NextRequest,
  module: string,
  action: string,
  ...alternatives: [string, string][]
) {
  const user = await requireStaff(req);
  for (const [m, a] of [[module, action] as [string, string], ...alternatives]) {
    if (await hasPermission(user, m, a)) return user;
  }
  throw new HttpError(403, 'Insufficient permissions');
}

/**
 * Anti-escalation guard: a non-SUPER_ADMIN may only hand out (or manage someone who
 * holds) permissions they have themselves. Throws 403 naming what is missing.
 */
export async function assertCanGrant(
  me: Pick<User, 'role' | 'customRole' | 'permissions'>,
  target: Permissions,
  what = 'grant',
) {
  if (me.role === 'SUPER_ADMIN') return;
  const missing = permissionsMissing(target, await effectivePermissions(me));
  if (missing.length) {
    const list = missing.slice(0, 4).map(grantLabel).join(', ');
    throw new HttpError(403, `You can't ${what} access you don't have yourself (${list}${missing.length > 4 ? ` +${missing.length - 4} more` : ''}).`);
  }
}
