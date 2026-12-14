'use client';
import { useParams } from 'next/navigation';
import AutomationEditor from '@/components/admin/email/AutomationEditor';

export default function EditAutomationPage() {
  const { id } = useParams() as { id: string };
  return <AutomationEditor key={id} id={id} />;
}
