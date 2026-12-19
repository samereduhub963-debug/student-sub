import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LineChart, Line,
} from 'recharts';
import { formatDate } from '@/lib/utils';

const axisTick = { fill: 'hsl(var(--muted-foreground))', fontSize: 11 };

function tooltipStyle() {
  return {
    backgroundColor: 'hsl(var(--popover))',
    border: '1px solid hsl(var(--border))',
    borderRadius: 10,
    color: 'hsl(var(--popover-foreground))',
    fontSize: 12,
    boxShadow: '0 6px 18px rgb(0 0 0 / 0.12)',
  };
}

/** Horizontal palette bars. Mirrors cleanly when the document direction is RTL. */
export function AccuracyBarChart({ data = [], lang = 'en' }) {
  const rtl = lang === 'ar';
  if (!data.length) return null;
  const height = Math.max(220, data.length * 52 + 40);
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 6, right: rtl ? 8 : 22, bottom: 6, left: rtl ? 22 : 8 }} barCategoryGap={14}>
          <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} reversed={rtl} tick={axisTick} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} tickFormatter={(v) => `${v}%`} />
          <YAxis type="category" dataKey="subject_title" orientation={rtl ? 'right' : 'left'} width={112} tick={axisTick} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} contentStyle={tooltipStyle()} formatter={(value) => [`${Math.round(value)}%`, 'Accuracy']} />
          <Bar dataKey="accuracy" fill="var(--chart-1, hsl(var(--foreground)))" radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Thin monochrome line for quiz score trends. */
export function ScoreTrendChart({ data = [], lang = 'en' }) {
  const rtl = lang === 'ar';
  if (!data.length) return null;
  const rows = data.map((d) => ({ ...d, label: formatDate(d.date, lang, { year: false }) }));
  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 10, right: rtl ? 10 : 16, bottom: 4, left: rtl ? 16 : 10 }}>
          <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" reversed={rtl} tick={axisTick} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} interval="preserveStartEnd" />
          <YAxis domain={[0, 100]} orientation={rtl ? 'right' : 'left'} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} width={38} />
          <Tooltip contentStyle={tooltipStyle()} formatter={(value) => [`${Math.round(value)}%`, 'Score']} />
          <Line type="monotone" dataKey="score" stroke="var(--chart-1, hsl(var(--foreground)))" strokeWidth={2.2} dot={{ r: 3, fill: 'var(--chart-2, hsl(var(--foreground)))', strokeWidth: 0 }} activeDot={{ r: 5, fill: 'var(--chart-1, hsl(var(--foreground)))' }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default { AccuracyBarChart, ScoreTrendChart };
