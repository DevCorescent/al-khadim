import * as receivables from '@/server/controllers/receivables.controller';

export const dynamic = 'force-dynamic';

export const GET = receivables.listPayments;
export const POST = receivables.createPayment;
