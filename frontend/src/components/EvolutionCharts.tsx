import React from 'react';
import { AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import type { PrintJobSummary } from '../api/endpoints';

// Grams up to a kilogram, then kilograms: '850 g', '3.1 kg'
const formatWeight = (grams: number) => grams < 1000 ? `${Math.round(grams)} g` : `${(grams / 1000).toFixed(1)} kg`;

const axisTick = { fill: 'var(--subtle)', fontSize: 11 };

interface EvolutionChartsProps {
    // Successful prints, oldest first
    successes: PrintJobSummary['successes'];
}

const EvolutionCharts: React.FC<EvolutionChartsProps> = ({ successes }) => {
    // 1. Process Data for Cumulative Filament
    let cumulativeFilament = 0;
    const data = successes.map(job => {
        cumulativeFilament += (job.material_used_g || 0);
        return {
            date: new Date(job.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            filament: Math.round(cumulativeFilament), // Total grams so far
        };
    });

    // Reduce data points if too many (simple sampling)
    const displayData = data.length > 20 ? data.filter((_, i) => i % Math.ceil(data.length / 20) === 0) : data;

    return (
        <div className="space-y-6">
            {/* Filament Evolution */}
            <div className="bg-card p-5 rounded-2xl shadow-card">
                <h3 className="font-semibold">Filament Journey</h3>
                <p className="text-[13px] text-muted-foreground mt-0.5 mb-5">Cumulative material usage over time</p>

                <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={displayData} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                            <defs>
                                <linearGradient id="filamentGradient" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.2} />
                                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid vertical={false} stroke="var(--border)" />
                            {/* First and last dates, so the span is clear */}
                            <XAxis dataKey="date" ticks={displayData.length ? [displayData[0].date, displayData[displayData.length - 1].date] : []} interval="preserveStartEnd" axisLine={false} tickLine={false} tick={axisTick} />
                            <YAxis orientation="right" tickFormatter={formatWeight} axisLine={false} tickLine={false} tick={axisTick} width={48} tickCount={4} />
                            <Tooltip
                                formatter={(value) => [formatWeight(Number(value)), 'Filament used']}
                                separator=": "
                                contentStyle={{ borderRadius: 12, border: 'none', background: 'var(--popover)', color: 'var(--foreground)', boxShadow: 'var(--shadow-raised)', fontSize: 13 }}
                                labelStyle={{ color: 'var(--muted-foreground)', marginBottom: 2 }}
                                itemStyle={{ color: 'var(--foreground)', padding: 0 }}
                                cursor={{ stroke: 'var(--border)' }}
                            />
                            <Area type="monotone" dataKey="filament" stroke="var(--primary)" strokeWidth={2.5} fill="url(#filamentGradient)" />
                        </AreaChart>
                    </ResponsiveContainer>
                </div>
            </div>
        </div>
    );
};

export default EvolutionCharts;
