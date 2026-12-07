import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronRight, PartyPopper, ThumbsDown } from 'lucide-react';
import { api } from '../api/endpoints';
import type { FailureCounts, FailureStats, PrintJob } from '../api/endpoints';
import PageHeader from '../components/PageHeader';
import CreationDetailsModal from '../components/CreationDetailsModal';
import LivePrints from '../components/LivePrints';
import { JOB_STATUS } from '@/lib/jobStatus';
import { cn, timeAgo } from '@/lib/utils';
import Money from '@/components/Money';
import { useMoney } from '@/lib/currency';

// A group needs this many prints before it can be called the one that fails most
const MIN_JOBS_TO_BLAME = 3;

// Grams up to a kilogram, then kilograms: '850 g', '3.1 kg'
const formatWeight = (grams: number) => grams < 1000 ? `${Math.round(grams)} g` : `${(grams / 1000).toFixed(1)} kg`;

const monthName = (month: string, style: 'short' | 'long' = 'short') =>
    new Date(`${month}-01T00:00`).toLocaleDateString(undefined, { month: style, year: style === 'long' ? 'numeric' : undefined });

const sum = (months: FailureCounts[]): FailureCounts => months.reduce(
    (a, m) => ({ jobs: a.jobs + m.jobs, failed: a.failed + m.failed, lost_cost: a.lost_cost + m.lost_cost, lost_g: a.lost_g + m.lost_g }),
    { jobs: 0, failed: 0, lost_cost: 0, lost_g: 0 },
);

const failedOf = ({ jobs, failed }: { jobs: number; failed: number }) =>
    jobs ? `${failed} of ${jobs} failed` : 'No prints';

// One all-time figure: a small label over a large number
const Stat: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="bg-card rounded-2xl shadow-card p-4 sm:p-5 min-w-0">
        <div className="text-[13px] font-medium text-muted-foreground truncate">{label}</div>
        <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums mt-0.5 truncate">{children}</div>
    </div>
);

// What a span of months lost: the money large, the filament and the count below
const Lost: React.FC<{ label: string; counts: FailureCounts; lead?: boolean }> = ({ label, counts, lead }) => (
    <div className="min-w-0">
        <div className="text-[13px] font-medium text-muted-foreground">{label}</div>
        <div className={cn('font-bold tracking-tight tabular-nums mt-0.5', lead ? 'text-4xl' : 'text-2xl', counts.lost_cost > 0 ? 'text-foreground' : 'text-subtle')}>
            <Money amount={counts.lost_cost} />
        </div>
        <div className="text-[13px] text-muted-foreground tabular-nums mt-1">
            {formatWeight(counts.lost_g)} · {failedOf(counts)}
        </div>
    </div>
);

const axisTick = { fill: 'var(--subtle)', fontSize: 11 };

// Lost money per month; this month in full colour, the ones before it lighter
const LostChart: React.FC<{ months: FailureStats['months'] }> = ({ months }) => {
    const { formatWhole } = useMoney();
    const data = months.map(m => ({ ...m, label: monthName(m.month) }));
    return (
        <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={4} />
                    <YAxis orientation="right" tickFormatter={formatWhole} axisLine={false} tickLine={false} tick={axisTick} width={52} tickCount={4} allowDecimals={false} />
                    <Tooltip
                        cursor={{ fill: 'var(--fill)' }}
                        content={({ active, payload }) => {
                            const m = active && payload?.[0]?.payload as (typeof data)[number] | undefined;
                            if (!m) return null;
                            return (
                                <div className="rounded-xl bg-popover shadow-raised px-3 py-2 text-[13px]">
                                    <div className="text-muted-foreground">{monthName(m.month, 'long')}</div>
                                    <div className="font-semibold tabular-nums"><Money amount={m.lost_cost} /> · {formatWeight(m.lost_g)}</div>
                                    <div className="text-muted-foreground tabular-nums">{failedOf(m)}</div>
                                </div>
                            );
                        }}
                    />
                    <Bar dataKey="lost_cost" radius={[4, 4, 0, 0]} maxBarSize={28}>
                        {data.map((m, i) => (
                            <Cell key={m.month} fill="var(--destructive)" fillOpacity={i === data.length - 1 ? 1 : 0.4} />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

const Card: React.FC<{ title: string; children: React.ReactNode; className?: string }> = ({ title, children, className }) => (
    <section className={cn('bg-card rounded-2xl shadow-card p-5', className)}>
        <h2 className="font-semibold">{title}</h2>
        <div className="mt-4">{children}</div>
    </section>
);

interface Group { name: string; jobs: number; failed: number }

const failRate = (g: Group) => Math.round((g.failed / g.jobs) * 100);

// The group to look at: the worst failure rate among those printed often enough to tell
const worstOf = (groups: Group[]) => groups
    .filter(g => g.jobs >= MIN_JOBS_TO_BLAME && g.failed > 0)
    .sort((a, b) => b.failed / b.jobs - a.failed / a.jobs)[0];

// How often each material or printer fails, the one that fails most in red
const Rates: React.FC<{ title: string; groups: Group[] }> = ({ title, groups }) => {
    const worst = worstOf(groups);
    return (
        <Card title={title}>
            <ul className="space-y-3.5">
                {groups.map(g => (
                    <li key={g.name}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className={cn('font-medium truncate', g === worst && 'text-destructive')}>{g.name}</span>
                            <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                                {g.failed} of {g.jobs} · <span className="font-semibold text-foreground">{failRate(g)}%</span>
                            </span>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-fill overflow-hidden" aria-hidden>
                            <div className={cn('h-full rounded-full bg-destructive', g !== worst && 'opacity-50')} style={{ width: `${failRate(g)}%` }} />
                        </div>
                    </li>
                ))}
            </ul>
        </Card>
    );
};

// showPrinter names the printer it failed on, when there is more than one
const RecentFailure: React.FC<{ failure: FailureStats['recent_failures'][number]; showPrinter: boolean; onOpen: () => void }> = ({ failure, showPrinter, onOpen }) => {
    // A print the printer finished but that came out wrong is the user's 👎
    const status = failure.outcome === 'ABORTED' ? JOB_STATUS.cancelled : JOB_STATUS.failed;
    const Icon = failure.outcome === 'SUCCESS' ? ThumbsDown : status.icon;
    const why = failure.outcome === 'SUCCESS' ? 'Came out wrong' : status.label;
    return (
        <li>
            <button onClick={onOpen} className="group w-full flex items-center gap-3 px-2 -mx-2 py-2.5 rounded-xl text-left hover:bg-fill">
                <span className={cn('w-9 h-9 shrink-0 rounded-full flex items-center justify-center', status.bg, status.color)}>
                    <Icon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium truncate">{failure.title || 'Untitled Job'}</span>
                    <span className="block text-[13px] text-muted-foreground truncate">
                        {[why, showPrinter && failure.printer_name, timeAgo(failure.started_at)].filter(Boolean).join(' · ')}
                        {failure.notes && <span className="text-subtle"> — {failure.notes}</span>}
                    </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-sm font-semibold"><Money amount={failure.lost_cost} /></span>
                    <span className="block text-xs text-muted-foreground">{formatWeight(failure.lost_g)}</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-subtle group-hover:text-muted-foreground" />
            </button>
        </li>
    );
};

// The home page, Overview: prints under way, what failed prints cost, and which material
// or printer they come from. watchId opens that printer's camera large (the tray links here).
const Portfolio: React.FC<{ watchId?: number | null }> = ({ watchId = null }) => {
    const [stats, setStats] = useState<FailureStats | null>(null);
    const [error, setError] = useState('');
    const [job, setJob] = useState<PrintJob | null>(null);

    const load = useCallback(() => api.getFailureStats()
        .then(s => { setStats(s); setError(''); })
        .catch(e => { console.error('Failed to load failure stats', e); setError("Couldn't load your prints. Try again in a moment."); }), []);

    useEffect(() => {
        load();
    }, [load]);

    const openJob = (id: number) => api.getPrintJob(id).then(setJob).catch(console.error);

    const header = (
        <>
            <PageHeader title="Overview" />
            <LivePrints expandId={watchId} />
        </>
    );

    if (!stats) {
        return (
            <div className="space-y-8">
                {header}
                <p className={cn('p-12 text-center', error ? 'text-destructive' : 'text-muted-foreground')}>{error || 'Loading…'}</p>
            </div>
        );
    }

    if (!stats.totals.jobs) {
        return (
            <div className="space-y-8">
                {header}
                <div className="py-16 px-6 text-center bg-card rounded-2xl shadow-card">
                    <p className="font-semibold">No prints yet.</p>
                    <p className="text-sm text-muted-foreground mt-1">Once Epoch imports your printer's history, what failed prints cost you shows here.</p>
                </div>
            </div>
        );
    }

    const thisMonth = stats.months[stats.months.length - 1];
    const year = sum(stats.months);
    const { totals } = stats;

    return (
        <div className="space-y-6">
            {header}

            {/* All time */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Stat label={totals.jobs === 1 ? 'Print' : 'Prints'}>{totals.jobs.toLocaleString()}</Stat>
                <Stat label="Printing">{Math.round(totals.print_time_seconds / 3600).toLocaleString()} h</Stat>
                <Stat label="Filament">{formatWeight(totals.material_used_g)}</Stat>
                <Stat label="Success rate">{Math.round(((totals.jobs - totals.failed) / totals.jobs) * 100)}%</Stat>
            </div>

            {/* What failures cost: this month first, the year beside it, then month by month */}
            <div className="pt-2 space-y-3">
                <h2 className="text-xl font-semibold text-foreground">What failures cost</h2>
                <section className="bg-card rounded-2xl shadow-card p-5 sm:p-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-center">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-5">
                        <Lost label={`Lost in ${monthName(thisMonth.month, 'long')}`} counts={thisMonth} lead />
                        <Lost label="Lost over 12 months" counts={year} />
                    </div>
                    {year.failed ? (
                        <LostChart months={stats.months} />
                    ) : (
                        <div className="h-full min-h-32 rounded-xl bg-success/10 text-success flex flex-col items-center justify-center gap-2 p-6 text-center">
                            <PartyPopper size={22} />
                            <p className="text-sm font-medium">No failed prints in the last 12 months.</p>
                        </div>
                    )}
                </section>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
                <Card title="Recent failures">
                    {stats.recent_failures.length ? (
                        <ul className="divide-y divide-border">
                            {stats.recent_failures.map(f => <RecentFailure key={f.id} failure={f} showPrinter={stats.by_printer.length > 1} onOpen={() => openJob(f.id)} />)}
                        </ul>
                    ) : (
                        <p className="text-sm text-muted-foreground">Nothing has failed yet.</p>
                    )}
                </Card>

                <div className="space-y-6">
                    {stats.by_material.length ? <Rates title="Failures by material" groups={stats.by_material} /> : (
                        <Card title="Failures by material">
                            <p className="text-sm text-muted-foreground">Link spools to your prints to see which material fails.</p>
                        </Card>
                    )}
                    {/* With one printer, every print is on it: nothing to compare */}
                    {stats.by_printer.length > 1 && <Rates title="Failures by printer" groups={stats.by_printer} />}
                </div>
            </div>

            <CreationDetailsModal
                isOpen={job !== null}
                onClose={() => setJob(null)}
                job={job}
                onUpdate={updated => { setJob(updated); load(); }}
            />
        </div>
    );
};

export default Portfolio;
