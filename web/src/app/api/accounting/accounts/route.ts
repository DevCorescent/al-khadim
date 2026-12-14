import * as c from '@/server/controllers/accounting.controller';

export const dynamic = 'force-dynamic';

export const GET = c.listAccounts;
export const POST = c.createAccount;
