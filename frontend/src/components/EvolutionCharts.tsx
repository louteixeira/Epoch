import React from 'react';
import { AreaChart, Area, XAxis, Tooltip, ResponsiveContainer } from 'recharts';
import type { PrintJob } from '../api/endpoints';

interface EvolutionChartsProps {
    jobs: PrintJob[];
}

const EvolutionCharts: React.FC<EvolutionChartsProps> = ({ jobs }) => {
    // 1. Process Data for Cumulative Filament
    const sortedJobs = [...jobs].sort((a, b) => new Date(a.started_at).getTime() - b.started_at.localeCompare(b.started_at));
    // Wait, simple sort by string compare or timestamp
    sortedJobs.sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime());

    let cumulativeFilament = 0;
    const data = sortedJobs.map(job => {
        if (job.status === 'success') {
            cumulativeFilament += (job.material_used_g || 0);
        }
        return {
            date: new Date(job.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            filament: Math.round(cumulativeFilament), // Total grams so far
            rawDuration: job.duration_seconds
        };
    });

    // Reduce data points if too many (simple sampling)
    const displayData = data.length > 20 ? data.filter((_, i) => i % Math.ceil(data.length / 20) === 0) : data;

    return (
        <div className="space-y-8">
            {/* Filament Evolution */}
            <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm">
                <h3 className="text-gray-900 font-bold mb-1">Filament Journey</h3>
                <p className="text-xs text-gray-500 mb-6">Cumulative material usage over time</p>

                <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={displayData}>
                            <defs>
                                <linearGradient id="filamentGradient" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#059669" stopOpacity={0.1} />
                                    <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <XAxis dataKey="date" hide />
                            <Tooltip
                                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                            />
                            <Area type="monotone" dataKey="filament" stroke="#059669" strokeWidth={3} fill="url(#filamentGradient)" />
                        </AreaChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Print Frequency (Using simple line for now) */}
            <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm">
                <h3 className="text-gray-900 font-bold mb-1">Productivity</h3>
                <p className="text-xs text-gray-500 mb-6">Prints per session trend</p>
                {/* Placeholder for complex trend analysis, re-using filament visually for now but mapped different would depend on more complex backend aggregation */}
                <div className="h-32 flex items-center justify-center text-gray-400 text-sm italic">
                    More stats coming soon...
                </div>
            </div>
        </div>
    );
};

export default EvolutionCharts;
