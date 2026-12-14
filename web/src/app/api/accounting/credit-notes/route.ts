import * as receivables from '@/server/controllers/receivables.controller';

export const dynamic = 'force-dynamic';

export const GET = receivables.listCreditNotes;
export const POST = receivables.createCredit;
