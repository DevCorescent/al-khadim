import * as mail from '@/server/controllers/mail.controller';

export const dynamic = 'force-dynamic';

export const GET = mail.labels;
export const POST = mail.createLabel;
