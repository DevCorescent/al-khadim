import * as contacts from '@/server/controllers/contacts.controller';

export const dynamic = 'force-dynamic';

export const GET = contacts.list;
export const POST = contacts.create;
