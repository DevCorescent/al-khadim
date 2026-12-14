/**
 * Leave policies API (permission module `leave`).
 *
 *   GET    /api/leave-policies          ?includeInactive=true
 *   POST   /api/leave-policies          create
 *   PUT    /api/leave-policies/:id      update
 *   DELETE /api/leave-policies/:id      delete (deactivates when it has requests)
 *   POST   /api/leave-policies/seed     UAE statutory policies (idempotent)
 */
import { requirePermission } from '../permissions';
import { body, handler, json, query } from '../http';
import { createPolicy, deletePolicy, listPolicies, seedLeavePolicies, updatePolicy } from '../hr/leave';

export const list = handler(async (req) => {
  await requirePermission(req, 'leave', 'view');
  return json(await listPolicies({ includeInactive: query(req).includeInactive === 'true' }));
});

export const create = handler(async (req) => {
  await requirePermission(req, 'leave', 'approve');
  return json(await createPolicy(await body(req)), 201);
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'leave', 'approve');
  return json(await updatePolicy(params.id, await body(req)));
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'leave', 'approve');
  const res = await deletePolicy(params.id);
  return json({ message: 'isActive' in res && res.isActive === false ? 'Policy has leave history — deactivated instead' : 'Policy deleted' });
});

export const seed = handler(async (req) => {
  await requirePermission(req, 'leave', 'approve');
  return json(await seedLeavePolicies());
});
