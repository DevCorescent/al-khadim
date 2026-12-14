import * as timesheets from '@/server/controllers/timesheets.controller';

export const dynamic = 'force-dynamic';

export const GET = timesheets.get;
export const PUT = timesheets.update;
export const DELETE = timesheets.remove;
