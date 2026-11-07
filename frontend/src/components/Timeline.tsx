import React from 'react';
import { CheckCircle, XCircle, Clock, ChevronRight, Scale, Printer, Layers } from 'lucide-react';
import type { PrintJob } from '../api/endpoints';
import { jobTitle } from '@/lib/jobStatus';

// Heights of one print and of one day's heading, for working out how many prints fit a screen
export const TIMELINE_ITEM_HEIGHT = 156;
export const TIMELINE_DAY_HEIGHT = 68;

interface TimelineProps {
    jobs: PrintJob[];
    onJobClick?: (job: PrintJob) => void;
}

const TimelineItem = ({ job, isLast, onJobClick }: { job: PrintJob; isLast: boolean; onJobClick?: (job: PrintJob) => void }) => {
    const succeeded = job.status === 'success';
    const StatusIcon = succeeded ? CheckCircle : XCircle;
    const statusColor = succeeded ? 'text-success' : 'text-destructive';
    const statusBg = succeeded ? 'bg-success/10' : 'bg-destructive/10';

    // Formatting
    const duration = job.duration_seconds
        ? `${Math.floor(job.duration_seconds / 3600)}h ${Math.round((job.duration_seconds % 3600) / 60)}m`
        : 'Unknown';

    const weight = job.material_used_g ? `${job.material_used_g}g` : '0g';

    return (
        <div className="flex gap-5 relative">
            {/* Timeline Spine */}
            {!isLast && (
                <div className="absolute left-[19px] top-10 bottom-0 w-px bg-border" />
            )}

            {/* Status node */}
            <div className={`flex-shrink-0 w-10 h-10 rounded-full border-4 border-background flex items-center justify-center z-10 relative ${statusBg}`}>
                <StatusIcon size={16} className={statusColor} />
            </div>

            <div className="flex-grow min-w-0 pb-8">
                <button
                    onClick={() => onJobClick?.(job)}
                    className="group w-full text-left bg-card rounded-2xl shadow-card hover:shadow-raised overflow-hidden active:scale-[0.99]"
                >
                    <div className="flex flex-col sm:flex-row">
                        {/* The slicer's preview, or the title's initial */}
                        <div className="w-full sm:w-24 h-24 sm:h-auto flex-shrink-0 flex items-center justify-center bg-fill">
                            {job.thumbnail ? (
                                <img src={job.thumbnail} alt="" className="w-full h-24 object-contain p-1.5" />
                            ) : (
                                <span className="text-2xl font-semibold text-subtle">
                                    {job.print_name ? job.print_name[0] : '?'}
                                </span>
                            )}
                        </div>

                        {/* Details */}
                        <div className="p-4 flex-grow min-w-0 flex flex-col justify-between">
                            <div className="flex justify-between items-start gap-3 mb-2">
                                <div className="min-w-0">
                                    <h4 className="font-semibold text-foreground leading-tight text-[17px] truncate">
                                        {jobTitle(job)}
                                    </h4>
                                    <div className="flex items-center gap-2 mt-1.5 min-w-0">
                                        <span className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full capitalize ${statusBg} ${statusColor}`}>
                                            {job.status}
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                            {new Date(job.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                        {/* The print this job is part of */}
                                        {job.print_title && (
                                            <span className="flex items-center gap-1 min-w-0 text-xs font-medium text-muted-foreground bg-fill px-2 py-0.5 rounded-full" title={`Part of ${job.print_title}`}>
                                                <Layers size={11} className="shrink-0" />
                                                <span className="truncate">{job.print_title}</span>
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <ChevronRight size={18} className="shrink-0 text-subtle group-hover:text-muted-foreground" />
                            </div>

                            {/* Meta Stats Row */}
                            <div className="flex items-center gap-4 mt-2 border-t border-border pt-3 text-xs font-medium text-muted-foreground tabular-nums">
                                <span className="flex items-center">
                                    <Clock size={14} className="mr-1.5 text-subtle" />
                                    {duration}
                                </span>
                                <span className="flex items-center">
                                    <Scale size={14} className="mr-1.5 text-subtle" />
                                    {weight}
                                </span>
                                <span className="flex items-center">
                                    <Printer size={14} className="mr-1.5 text-subtle" />
                                    PR-{job.printer}
                                </span>
                            </div>
                        </div>
                    </div>
                </button>
            </div>
        </div>
    );
};

const Timeline: React.FC<TimelineProps> = ({ jobs, onJobClick }) => {
    // Sort jobs descending
    const sortedJobs = [...jobs].sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());

    // Group by Date
    const grouped = sortedJobs.reduce((groups, job) => {
        const date = new Date(job.started_at).toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric'
        });
        if (!groups[date]) groups[date] = [];
        groups[date].push(job);
        return groups;
    }, {} as Record<string, PrintJob[]>);

    const dates = Object.keys(grouped);

    return (
        <div className="space-y-4">
            {Object.entries(grouped).map(([date, dayJobs]) => (
                <section key={date} className="relative">
                    {/* Day heading: content scrolls under it, blurred */}
                    <div className="sticky top-0 z-20 material py-2 mb-4 -mx-3 px-3 rounded-xl flex items-baseline justify-between">
                        <h3 className="text-sm font-semibold text-foreground">{date}</h3>
                        <span className="text-xs text-muted-foreground">{dayJobs.length} {dayJobs.length === 1 ? 'Job' : 'Jobs'}</span>
                    </div>

                    <div>
                        {dayJobs.map((job, idx) => (
                            <TimelineItem
                                key={job.id}
                                job={job}
                                isLast={idx === dayJobs.length - 1 && date === dates[dates.length - 1]}
                                onJobClick={onJobClick}
                            />
                        ))}
                    </div>
                </section>
            ))}

            {sortedJobs.length === 0 && (
                <div className="text-center py-16 px-6 bg-card rounded-2xl shadow-card">
                    <p className="font-semibold text-foreground">Your diary is waiting for its first story.</p>
                    <p className="text-sm text-muted-foreground mt-1">Start a print to begin your timeline.</p>
                </div>
            )}
        </div>
    );
};

export default Timeline;
