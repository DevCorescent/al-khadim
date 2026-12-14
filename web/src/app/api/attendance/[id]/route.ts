import * as attendance from '@/server/controllers/attendance.controller';

export const dynamic = 'force-dynamic';

export const PUT = attendance.update;
export const PATCH = attendance.update;
export const DELETE = attendance.remove;
