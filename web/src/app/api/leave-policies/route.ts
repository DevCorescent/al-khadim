import * as leavePolicies from '@/server/controllers/leavePolicies.controller';

export const dynamic = 'force-dynamic';

export const GET = leavePolicies.list;
export const POST = leavePolicies.create;
