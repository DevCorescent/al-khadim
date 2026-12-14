import * as timesheets from '@/server/controllers/timesheets.controller';

export const dynamic = 'force-dynamic';

export const GET = timesheets.list;
export const POST = timesheets.generate;
