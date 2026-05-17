import React, { useEffect, useState } from 'react';
// import { api } from '../api/endpoints';
import type { PrintJob } from '../api/endpoints';
import Timeline from '../components/Timeline';
import EvolutionCharts from '../components/EvolutionCharts';
import { Zap, ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';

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
        <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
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
        </div>
    );
};

const Portfolio: React.FC = () => {
    const [jobs, setJobs] = useState<PrintJob[]>([]);

    const [stats, setStats] = useState({
        totalTime: 0,
        successRate: 0,
        filamentUsed: 0,
        totalJobs: 0
    });
    const [loading, setLoading] = useState(true);

    // Mock Data for Visualization
    const mockJobs: PrintJob[] = [
        { id: 10, print_name: "T-Rex Skull", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(), ended_at: new Date(Date.now()).toISOString(), status: 'success', duration_seconds: 7200, material_used_g: 45 },
        { id: 9, print_name: "Calibration Cube", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 23.5).toISOString(), status: 'success', duration_seconds: 1800, material_used_g: 5 },
        { id: 8, print_name: "Phone Stand", printer: 2, started_at: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(), ended_at: null, status: 'failed', duration_seconds: 1200, material_used_g: 8 }, // Failed early
        { id: 7, print_name: "Plant Pot", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 44).toISOString(), status: 'success', duration_seconds: 14400, material_used_g: 120 },
        { id: 6, print_name: "Lithophane", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 50).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 46).toISOString(), status: 'success', duration_seconds: 14400, material_used_g: 35 },
        { id: 5, print_name: "Gridfinity Bin", printer: 2, started_at: new Date(Date.now() - 1000 * 60 * 60 * 72).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 71).toISOString(), status: 'success', duration_seconds: 3600, material_used_g: 25 },
        { id: 4, print_name: "Gridfinity Bin", printer: 2, started_at: new Date(Date.now() - 1000 * 60 * 60 * 74).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 73).toISOString(), status: 'success', duration_seconds: 3600, material_used_g: 25 },
        { id: 3, print_name: "Headphone Hook", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 96).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 94).toISOString(), status: 'success', duration_seconds: 7200, material_used_g: 40 },
        { id: 2, print_name: "Benchy", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 120).toISOString(), ended_at: new Date(Date.now() - 1000 * 60 * 60 * 118.5).toISOString(), status: 'success', duration_seconds: 5400, material_used_g: 12 },
        { id: 1, print_name: "Test Print", printer: 1, started_at: new Date(Date.now() - 1000 * 60 * 60 * 125).toISOString(), ended_at: null, status: 'failed', duration_seconds: 600, material_used_g: 2 },
    ];

    useEffect(() => {
        const fetchData = async () => {
            try {
                // TODO: Replace mockJobs with real API data
                const data = mockJobs;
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
                }
            } catch (e) {
                console.error("Failed to fetch dashboard data", e);
            } finally {
                setLoading(false);
            }
        };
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
                    <Timeline jobs={jobs} />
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
        </div>
    );
};

export default Portfolio;
