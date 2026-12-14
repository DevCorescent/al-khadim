import * as mail from '@/server/controllers/mail.controller';

export const dynamic = 'force-dynamic';

export const GET = mail.listAccounts;
export const POST = mail.createAccount;
