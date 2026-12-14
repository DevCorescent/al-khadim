import * as suppressions from '@/server/controllers/emailSuppressions.controller';

export const dynamic = 'force-dynamic';

export const GET = suppressions.list;
export const POST = suppressions.add;
