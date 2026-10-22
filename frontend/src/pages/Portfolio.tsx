import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJob, PrintJobSummary } from '../api/endpoints';
import Timeline, { TIMELINE_DAY_HEIGHT, TIMELINE_ITEM_HEIGHT } from '../components/Timeline';
import EvolutionCharts from '../components/EvolutionCharts';
import Pager from '../components/Pager';
import PageHeader from '../components/PageHeader';
import { useFittedPageSize } from '../hooks/useFittedPageSize';
import { revealTop } from '@/lib/utils';
import { usePagedPrintJobs } from '../hooks/usePagedPrintJobs';
import { Clock, CheckCircle, Disc } from 'lucide-react';
import CreationDetailsModal from '../components/CreationDetailsModal';
import { Card } from "@/components/ui/card";

interface MetricCardProps {
    title: string;
    value: string;
    icon: React.ElementType;
}

const MetricCard = ({ title, value, icon: Icon }: MetricCardProps) => (
    <Card className="p-3.5 sm:p-5 gap-2 sm:gap-3">
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center bg-primary/10 text-primary">
            <Icon size={16} />
        </div>
        <div>
            <h3 className="text-muted-foreground text-xs sm:text-[13px] font-medium">{title}</h3>
            <p className="text-xl sm:text-2xl font-semibold text-foreground mt-0.5 tabular-nums">{value}</p>
        </div>
    </Card>
);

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
            <PageHeader title="My Journey" subtitle="A diary of your printing evolution." />

            {/* Narrow screens stack totals, diary, chart; wide ones put totals and chart in a column beside the diary */}
            <div className="grid grid-cols-1 xl:grid-cols-12 xl:grid-rows-[auto_1fr] gap-8">
                <div className="xl:col-start-9 xl:col-span-4 xl:row-start-1 grid grid-cols-3 xl:grid-cols-1 gap-3 sm:gap-4">
                    <MetricCard title="Total Print Time" value={`${stats.totalTime}h`} icon={Clock} />
                    <MetricCard title="Success Rate" value={`${stats.successRate}%`} icon={CheckCircle} />
                    <MetricCard title="Filament Used" value={`${stats.filamentUsed}kg`} icon={Disc} />
                </div>

                <div className="xl:col-start-1 xl:col-span-8 xl:row-start-1 xl:row-span-2 space-y-6">
                    <h2 className="text-xl font-semibold">Print Diary</h2>
                    <div ref={diary} className="scroll-mt-8" style={{ minHeight: fitted?.height }}>
                        {prints.loaded
                            ? <Timeline jobs={prints.jobs} onJobClick={handleCardClick} />
                            : <div className="p-12 text-center text-muted-foreground">Loading your diary…</div>}
                    </div>
                    <Pager page={prints.page} totalPages={prints.totalPages} disabled={prints.loading} onChange={goToPage} />
                </div>

                <div className="xl:col-start-9 xl:col-span-4 xl:row-start-2 xl:self-start">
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
