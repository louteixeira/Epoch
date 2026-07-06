import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJob } from '../api/endpoints';
import Timeline from '../components/Timeline';
import EvolutionCharts from '../components/EvolutionCharts';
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

const Portfolio: React.FC = () => {
    const [jobs, setJobs] = useState<PrintJob[]>([]);
    const [selectedJob, setSelectedJob] = useState<PrintJob | null>(null);
    const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

    const handleCardClick = (job: PrintJob) => {
        setSelectedJob(job);
        setIsDetailsModalOpen(true);
    };

    const [stats, setStats] = useState({
        totalTime: 0,
        successRate: 0,
        filamentUsed: 0,
        totalJobs: 0
    });
    const [loading, setLoading] = useState(true);

    const fetchData = async () => {
        try {
            const data = await api.getPrintJobs();
            setJobs(data);

            // Quick Stats Calc
            const totalJobs = data.length;
            if (totalJobs > 0) {
                const successCount = data.filter(j => j.status === 'success').length;
                const totalTimeSeconds = data.reduce((acc, j) => acc + (j.duration_seconds || 0), 0);
                const totalFilament = data.reduce((acc, j) => acc + (j.material_used_g || 0), 0);

                setStats({
                    totalTime: Math.round(totalTimeSeconds / 3600),
                    successRate: Math.round((successCount / totalJobs) * 100),
                    filamentUsed: parseFloat((totalFilament / 1000).toFixed(1)),
                    totalJobs
                });
            } else {
                setStats({
                    totalTime: 0,
                    successRate: 0,
                    filamentUsed: 0,
                    totalJobs: 0
                });
            }
        } catch (e) {
            console.error("Failed to fetch dashboard data", e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    if (loading) return <div className="p-12 text-center text-gray-400">Loading your diary...</div>;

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
                    <Timeline jobs={jobs} onJobClick={handleCardClick} />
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
                    <EvolutionCharts jobs={jobs} />
                </div>
            </div>

            <CreationDetailsModal
                isOpen={isDetailsModalOpen}
                onClose={() => setIsDetailsModalOpen(false)}
                job={selectedJob}
                onUpdate={async (updatedJob) => {
                    setSelectedJob(updatedJob);
                    await fetchData();
                }}
            />
        </div>
    );
};

export default Portfolio;
