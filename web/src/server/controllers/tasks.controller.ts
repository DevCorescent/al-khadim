// Task centre API (/api/tasks). Tasks are FollowUp rows; create/update/delete are
// shared with followUps.controller.ts.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { handler, json, query } from '../http';
import { pagination } from '../validate';
import { TASK_INCLUDE } from '../crm/tasks';
import { taskFilters, viewWhere } from './followUps.controller';

export { create, update, remove, get, complete } from './followUps.controller';

const VIEWS = ['mine', 'team', 'overdue', 'today', 'upcoming', 'completed'];

/* GET /tasks?view=…&assignedTo=…&priority=…&type=…&clientId=…&dealId=…&search=… → { data, total, counts } */
export const list = handler(async (req) => {
  const user = await requirePermission(req, 'clients', 'view');
  const q = query(req);
  const base = taskFilters(q, user.id);
  const view = VIEWS.includes(q.view) ? q.view : 'mine';
  const where = { ...base, ...viewWhere(view, user.id) };
  const { limit, skip, page } = pagination(q, { defaultLimit: 200, maxLimit: 500 });
  const completed = view === 'completed';

  const [data, total, ...counts] = await Promise.all([
    prisma.followUp.findMany({
      where,
      include: TASK_INCLUDE,
      orderBy: completed ? [{ completedAt: 'desc' }, { updatedAt: 'desc' }] : [{ dueDate: 'asc' }],
      skip, take: limit,
    }),
    prisma.followUp.count({ where }),
    ...VIEWS.map((v) => prisma.followUp.count({ where: { ...base, ...viewWhere(v, user.id) } })),
  ]);
  return json({ data, total, page, limit, view, counts: Object.fromEntries(VIEWS.map((v, i) => [v, counts[i]])) });
});
