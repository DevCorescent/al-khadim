import * as automations from '@/server/controllers/emailAutomations.controller';

export const dynamic = 'force-dynamic';

export const GET = automations.list;
export const POST = automations.create;
