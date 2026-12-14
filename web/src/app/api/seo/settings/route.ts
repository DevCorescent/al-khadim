import * as seo from '@/server/controllers/seo.controller';

export const dynamic = 'force-dynamic';

export const GET = seo.getSettings;
export const PUT = seo.updateSettings;
