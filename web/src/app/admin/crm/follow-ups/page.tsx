import { redirect } from 'next/navigation';

/** Follow-ups now live in the Task centre. */
export default function FollowUpsPage() {
  redirect('/admin/crm/tasks');
}
