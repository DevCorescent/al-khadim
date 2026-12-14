import * as c from '@/server/controllers/employeePortalAuth.controller';

export const dynamic = 'force-dynamic';

export const GET = c.accessStatus;
export const POST = c.setAccess;
