import * as automations from '@/server/controllers/emailAutomations.controller';

export const dynamic = 'force-dynamic';

export const GET = automations.get;
export const PUT = automations.update;
export const DELETE = automations.remove;
