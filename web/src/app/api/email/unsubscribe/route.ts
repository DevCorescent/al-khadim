import * as tracking from '@/server/controllers/emailTracking.controller';

export const dynamic = 'force-dynamic';

export const GET = tracking.status;
export const POST = tracking.unsubscribe;
