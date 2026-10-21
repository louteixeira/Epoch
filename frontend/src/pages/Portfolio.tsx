import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJob, PrintJobSummary } from '../api/endpoints';
import Timeline, { TIMELINE_DAY_HEIGHT, TIMELINE_ITEM_HEIGHT } from '../components/Timeline';
import EvolutionCharts from '../components/EvolutionCharts';
import Pager from '../components/Pager';
import { useFittedPageSize } from '../hooks/useFittedPageSize';
import { revealTop } from '@/lib/utils';
import { usePagedPrintJobs } from '../hooks/usePagedPrintJobs';
import { Zap, ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import CreationDetailsModal from '../components/CreationDetailsModal';
import { Card } from "@/components/ui/card";

const MetricCard = ({ title, value, change, trend }: any) => {
    let trendColor = 'text-gray-500';
    let TrendIcon = Minus;

    if (trend === 'up') {
        trendColor = 'text-emerald-600';
        TrendIcon = ArrowUpRight;
    } else if (trend === 'down') {
        trendColor = 'text-red-600';
        TrendIcon = ArrowDownRight;
    }

    return (
        <Card className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
            <div className="flex justify-between items-start mb-4">
                <div className="p-2 bg-green-50 rounded-lg">
                    <Zap size={20} className="text-emerald-600" />
                </div>
                <span className={`flex items-center text-sm font-medium ${trendColor}`}>
                    {change}
                    <TrendIcon size={16} className="ml-1" />
                </span>
            </div>
            <h3 className="text-gray-500 text-sm font-medium">{title}</h3>
            <p className="text-3xl font-bold text-gray-900 mt-1 tracking-tight">{value}</p>
        </Card>
    );
};

// As many prints as go in a height, counting each on a day of its own
const fitDiary = (_list: HTMLElement, height: number) => Math.floor(height / (TIMELINE_ITEM_HEIGHT + TIMELINE_DAY_HEIGHT));

const Portfolio: React.FC = () => {
    const [selectedJob, setSelectedJob] = useState<PrintJob | null>(null);
    const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

    const handleCardClick = (job: PrintJob) => {
        setSelectedJob(job);
        setIsDetailsModalOpen(true);
    };

    // The diary shows one page of prints; the totals and the chart cover all of them
    const diary = useRef<HTMLDivElement>(null);
    const fitted = useFittedPageSize(diary, fitDiary);
    const prints = usePagedPrintJobs(fitted?.count ?? null);
    const [summary, setSummary] = useState<PrintJobSummary | null>(null);

    const fetchSummary = () => api.getPrintJobSummary().then(setSummary).catch(e => console.error("Failed to fetch dashboard data", e));

    useEffect(() => {
        fetchSummary();
    }, []);

    const goToPage = async (target: number) => {
        await prints.goToPage(target);
        revealTop(diary.current);
    };

    const totalJobs = summary?.total_jobs ?? 0;
    const stats = {
        totalTime: Math.round((summary?.print_time_seconds ?? 0) / 3600),
        successRate: totalJobs > 0 ? Math.round(((summary?.successful_jobs ?? 0) / totalJobs) * 100) : 0,
        filamentUsed: parseFloat(((summary?.material_used_g ?? 0) / 1000).toFixed(1)),
    };

    return (
        <div className="space-y-8">
            {/* Header */}
            <div>
                <h1 className="text-4xl font-extrabold tracking-tight text-gray-900">My Journey</h1>
                <p className="text-lg text-gray-500 mt-2">A diary of your printing evolution.</p>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
                {/* TIMELINE (Main Column) */}
                <div className="xl:col-span-8 space-y-8">
                    <h2 className="text-xl font-bold text-gray-900">Print Diary</h2>
                    <div ref={diary} className="scroll-mt-8" style={{ minHeight: fitted?.height }}>
                        {prints.loaded
                            ? <Timeline jobs={prints.jobs} onJobClick={handleCardClick} />
                            : <div className="p-12 text-center text-gray-400">Loading your diary...</div>}
                    </div>
                    <Pager page={prints.page} totalPages={prints.totalPages} disabled={prints.loading} onChange={goToPage} />
                </div>

                {/* SIDEBAR (Stats & Evolution) */}
                <div className="xl:col-span-4 space-y-8">
                    {/* Quick Stats Grid - Compact in sidebar */}
                    <div className="grid grid-cols-1 gap-4">
                        <MetricCard
                            title="Total Print Time"
                            value={`${stats.totalTime}h`}
                            change="0%"
                            trend="neutral"
                        />
                        <MetricCard
                            title="Success Rate"
                            value={`${stats.successRate}%`}
                            change="0%"
                            trend="neutral"
                        />
                        <MetricCard
                            title="Filament Used"
                            value={`${stats.filamentUsed}kg`}
                            change="0kg"
                            trend="neutral"
                        />
                    </div>

                    {/* Evolution Charts */}
                    <EvolutionCharts successes={summary?.successes ?? []} />
                </div>
            </div>

            <CreationDetailsModal
                isOpen={isDetailsModalOpen}
                onClose={() => setIsDetailsModalOpen(false)}
                job={selectedJob}
                onUpdate={async (updatedJob) => {
                    setSelectedJob(updatedJob);
                    await Promise.all([prints.reload(), fetchSummary()]);
                }}
            />
        </div>
    );
};

export default Portfolio;
