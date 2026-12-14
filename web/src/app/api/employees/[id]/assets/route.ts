import * as c from '@/server/controllers/employeeAssets.controller';

export const dynamic = 'force-dynamic';

export const GET = c.listForEmployee;
export const POST = c.issue;
