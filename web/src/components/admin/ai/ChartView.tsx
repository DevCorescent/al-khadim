'use client';
/**
 * Renders a tool result's `chart` (bar / line / pie) with recharts in the brand
 * palette: navy and gold first, then tints of each so up to 8 series stay distinct.
 */
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { ToolChart } from './types';

export const BRAND_SERIES = ['#102638', '#C3A16A', '#5F7891', '#DCC49A', '#0B1B29', '#A88450', '#9AABBD', '#E9DCC3'];
const AXIS = { fontSize: 10, fill: '#6B7280' };

const fmt = (v: any) => (typeof v === 'number' ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(v ?? ''));
const short = (v: any) => {
  if (typeof v !== 'number') return String(v ?? '');
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return String(v);
};
const tick = (v: any) => { const s = String(v ?? ''); return s.length > 14 ? `${s.slice(0, 13)}…` : s; };

export default function ChartView({ chart, rows, height = 220 }: { chart: ToolChart; rows?: Record<string, any>[]; height?: number }) {
  const data = (chart.data || rows || []).map((r) => {
    const out: Record<string, any> = { ...r };
    for (const s of chart.series) out[s.key] = typeof r[s.key] === 'number' ? r[s.key] : Number(r[s.key]) || 0;
    return out;
  });
  if (!data.length || !chart.series.length) return null;
  const tooltip = (
    <Tooltip
      formatter={(v: any, n: any) => [fmt(v), n]}
      contentStyle={{ borderRadius: 12, border: '1px solid #E5E7EB', fontSize: 11, boxShadow: '0 8px 24px rgba(16,38,56,0.12)' }}
      cursor={{ fill: 'rgba(195,161,106,0.10)' }}
    />
  );
  const legend = chart.series.length > 1 ? <Legend wrapperStyle={{ fontSize: 10 }} iconType="circle" iconSize={7} /> : null;

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        {chart.type === 'pie' ? (
          <PieChart>
            <Pie
              data={data} dataKey={chart.series[0].key} nameKey={chart.xKey} innerRadius="45%" outerRadius="78%"
              paddingAngle={2} stroke="#fff" strokeWidth={2}
            >
              {data.map((_, i) => <Cell key={i} fill={BRAND_SERIES[i % BRAND_SERIES.length]} />)}
            </Pie>
            {tooltip}
            <Legend wrapperStyle={{ fontSize: 10 }} iconType="circle" iconSize={7} formatter={(v) => tick(v)} />
          </PieChart>
        ) : chart.type === 'line' ? (
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" vertical={false} />
            <XAxis dataKey={chart.xKey} tick={AXIS} tickFormatter={tick} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS} tickFormatter={short} axisLine={false} tickLine={false} width={44} />
            {tooltip}
            {legend}
            {chart.series.map((s, i) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={BRAND_SERIES[i % BRAND_SERIES.length]} strokeWidth={2.2} dot={{ r: 2.5 }} activeDot={{ r: 4 }} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" vertical={false} />
            <XAxis dataKey={chart.xKey} tick={AXIS} tickFormatter={tick} axisLine={false} tickLine={false} interval={data.length > 12 ? 'preserveStartEnd' : 0} />
            <YAxis tick={AXIS} tickFormatter={short} axisLine={false} tickLine={false} width={44} />
            {tooltip}
            {legend}
            {chart.series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={BRAND_SERIES[i % BRAND_SERIES.length]} radius={[4, 4, 0, 0]} maxBarSize={36} />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
