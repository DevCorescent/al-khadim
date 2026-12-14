import * as mail from '@/server/controllers/mail.controller';

export const dynamic = 'force-dynamic';

export const GET = mail.getSettings;
export const PUT = mail.putSettings;
