import * as shifts from '@/server/controllers/shifts.controller';

export const dynamic = 'force-dynamic';

export const GET = shifts.list;
export const POST = shifts.create;
