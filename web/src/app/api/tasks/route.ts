import * as tasks from '@/server/controllers/tasks.controller';

export const dynamic = 'force-dynamic';

export const GET = tasks.list;
export const POST = tasks.create;
