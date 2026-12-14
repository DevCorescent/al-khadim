import * as tasks from '@/server/controllers/tasks.controller';

export const dynamic = 'force-dynamic';

export const GET = tasks.get;
export const PUT = tasks.update;
export const PATCH = tasks.update;
export const DELETE = tasks.remove;
