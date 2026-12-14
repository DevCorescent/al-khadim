import type { Metadata } from 'next';
import { NOINDEX } from '@/server/seo/metadata';

export const metadata: Metadata = { title: 'Staff sign in', ...NOINDEX };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
