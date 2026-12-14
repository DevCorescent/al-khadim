'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import api from '@/lib/api';
import { Send, Eye, MousePointerClick, Zap, ShieldOff, AlertCircle, Megaphone, FileText, Users, History, ArrowRight } from 'lucide-react';
import { Skeleton } from '@/components/ui/Loaders';

/** KPI strip + quick links for the Email hub landing page (/admin/emails). */
export default function EmailOverview() {
  const { data, isLoading } = useQuery({
    queryKey: ['email-overview'],
    queryFn: () => api.get('/emails/overview').then(r => r.data),
    refetchInterval: 60_000,
  });

  const kpis = [
    { label: 'Sent · 30 days', value: data?.sent, sub: data ? `${data.pending} queued now` : '', icon: Send, href: '/admin/emails/history' },
    { label: 'Open rate', value: data ? `${data.openRate}%` : undefined, sub: data ? `${data.opened.toLocaleString()} of ${data.tracked.toLocaleString()} tracked` : '', icon: Eye, href: '/admin/emails/campaigns' },
    { label: 'Click rate', value: data ? `${data.clickRate}%` : undefined, sub: data ? `${data.clicked.toLocaleString()} clicked` : '', icon: MousePointerClick, href: '/admin/emails/campaigns' },
    { label: 'Automations on', value: data ? `${data.activeAutomations}/${data.totalAutomations}` : undefined, sub: 'running by themselves', icon: Zap, href: '/admin/emails/automations' },
    { label: 'Unsubscribed', value: data?.suppressed, sub: 'never get marketing', icon: ShieldOff, href: '/admin/emails/suppressions' },
    { label: 'Failed · 30 days', value: data?.failed, sub: 'check SMTP / addresses', icon: AlertCircle, href: '/admin/emails/history', danger: (data?.failed || 0) > 0 },
  ];
  const links = [
    { label: 'New campaign', href: '/admin/emails/campaigns/new', icon: Megaphone, hint: 'Send to candidates, clients, staff…' },
    { label: 'Automations', href: '/admin/emails/automations', icon: Zap, hint: 'Reminders & notifications' },
    { label: 'Templates', href: '/admin/emails/templates', icon: FileText, hint: 'Reusable branded emails' },
    { label: 'Groups & segments', href: '/admin/emails/groups', icon: Users, hint: 'Saved audiences' },
    { label: 'History', href: '/admin/emails/history', icon: History, hint: 'Everything sent' },
  ];

  return (
    <div className="space-y-4 mb-6">
      <div data-tour="emails-kpis" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map(k => (
          <Link key={k.label} href={k.href} className="bg-white rounded-2xl border border-gray-200 p-4 hover:border-gray-300 transition-colors">
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{k.label}</p>
              <k.icon size={14} className={k.danger ? 'text-red-500' : 'text-amber-600'} />
            </div>
            {isLoading ? (
              <div className="space-y-1.5 py-1" aria-hidden><Skeleton className="h-6 w-14" /><Skeleton className="h-2.5 w-20" /></div>
            ) : (
              <>
                <p className={`text-xl font-bold ${k.danger ? 'text-red-600' : 'text-gray-900'}`}>
                  {typeof k.value === 'number' ? k.value.toLocaleString() : (k.value ?? '—')}
                </p>
                <p className="text-[11px] text-gray-400 truncate">{k.sub}</p>
              </>
            )}
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div data-tour="emails-chart" className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-gray-900">Emails sent per day</h3>
            <div className="flex items-center gap-3 text-[11px] text-gray-500">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-primary-400" /> Service &amp; automated</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Campaigns</span>
            </div>
          </div>
          <div className="h-48">
            {isLoading ? <Skeleton className="h-full w-full rounded-xl" /> : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.series || []} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EEF1F3" />
                <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(8)} tick={{ fontSize: 10, fill: '#9AA5B1' }} axisLine={false} tickLine={false} interval={2} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#9AA5B1' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: '#F5F7F8' }} contentStyle={{ fontSize: 12, borderRadius: 10 }}
                  labelFormatter={(d: any) => new Date(d).toLocaleDateString('en-AE', { day: 'numeric', month: 'short' })} />
                <Bar dataKey="transactional" name="Service & automated" stackId="a" fill="#102638" />
                <Bar dataKey="marketing" name="Campaigns" stackId="a" fill="#C3A16A" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            )}
          </div>
        </div>
        <div data-tour="emails-quick-links" className="bg-white rounded-2xl border border-gray-200 p-5">
          <h3 className="text-sm font-bold text-gray-900 mb-3">Quick links</h3>
          <div className="space-y-1">
            {links.map(l => (
              <Link key={l.href} href={l.href} className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-gray-50 group">
                <span className="w-8 h-8 rounded-lg bg-primary-50 text-primary-600 flex items-center justify-center shrink-0"><l.icon size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-800">{l.label}</span>
                  <span className="block text-[11px] text-gray-400 truncate">{l.hint}</span>
                </span>
                <ArrowRight size={13} className="text-gray-300 group-hover:text-gray-500" />
              </Link>
            ))}
          </div>
        </div>
      </div>

      {(data?.recentCampaigns?.length ?? 0) > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100"><h3 className="text-sm font-bold text-gray-900">Recent campaigns</h3></div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50">
                <th className="px-4 py-2">Campaign</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Delivered</th>
                <th className="px-4 py-2 text-right">Open rate</th><th className="px-4 py-2 text-right">Click rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {data.recentCampaigns.map((c: any) => (
                <tr key={c.id} className="hover:bg-gray-50">
                  <td className="px-4 py-2.5"><Link href={`/admin/emails/campaigns/${c.id}`} className="font-semibold text-gray-800 hover:text-primary-600">{c.name}</Link></td>
                  <td className="px-4 py-2.5 text-xs text-gray-500">{c.status}</td>
                  <td className="px-4 py-2.5 text-right text-gray-700">{c.sentCount.toLocaleString()} / {c.totalRecipients.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right text-gray-700">{c.openRate}%</td>
                  <td className="px-4 py-2.5 text-right text-gray-700">{c.clickRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
