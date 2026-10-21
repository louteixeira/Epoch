import React, { useState } from 'react';
import { CheckCircle, XCircle, Clock, Calendar, ChevronRight, Scale, Printer } from 'lucide-react';
import type { PrintJob } from '../api/endpoints';

// Heights of one print and of one day's heading, for working out how many prints fit a screen
export const TIMELINE_ITEM_HEIGHT = 160;
export const TIMELINE_DAY_HEIGHT = 69;

interface TimelineProps {
    jobs: PrintJob[];
    onJobClick?: (job: PrintJob) => void;
}

const TimelineItem = ({ job, isLast, isFirst, onJobClick }: { job: PrintJob; isLast: boolean; isFirst: boolean; onJobClick?: (job: PrintJob) => void }) => {
    const [isHovered, setIsHovered] = useState(false);
    const StatusIcon = job.status === 'success' ? CheckCircle : XCircle;
    const statusColor = job.status === 'success' ? 'text-emerald-500' : 'text-rose-500';
    const statusBg = job.status === 'success' ? 'bg-emerald-50 border-emerald-100' : 'bg-rose-50 border-rose-100';

    // Formatting
    const duration = job.duration_seconds
        ? `${Math.floor(job.duration_seconds / 3600)}h ${Math.round((job.duration_seconds % 3600) / 60)}m`
        : 'Unknown';

    const weight = job.material_used_g ? `${job.material_used_g}g` : '0g';

    return (
        <div
            className="flex gap-6 relative group"
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
        >
            {/* Timeline Spine */}
            {!isLast && (
                <div className="absolute left-[19px] top-10 bottom-0 w-px bg-gray-200 border-l border-dashed border-gray-300" />
            )}

            {/* Icon Node */}
            <div className={`
                flex-shrink-0 w-10 h-10 rounded-full border-4 border-white shadow-sm flex items-center justify-center z-10 relative
                transition-all duration-300
                ${isFirst ? 'scale-110 ring-4 ring-emerald-50' : ''}
                ${job.status === 'success' ? 'bg-emerald-100' : 'bg-rose-100'}
            `}>
                <StatusIcon size={16} className={`
                    ${job.status === 'success' ? 'text-emerald-600' : 'text-rose-600'}
                    ${isFirst ? 'animate-pulse' : ''}
                `} />

                {/* Connector dot for hover effect */}
                <div className={`
                    absolute top-1/2 left-full w-6 h-px bg-gray-200 -z-10 transition-all duration-300 origin-left
                    ${isHovered ? 'w-8 bg-emerald-400 opacity-100' : 'opacity-0 w-0'}
                `} />
            </div>

            {/* Rich Content Card */}
            <div className={`
                flex-grow pb-8 transition-all duration-300 transform
                ${isHovered ? '-translate-x-1' : ''}
            `}>
                <div 
                    onClick={() => onJobClick?.(job)}
                    className={`
                    bg-white rounded-2xl border transition-all duration-300 overflow-hidden cursor-pointer
                    ${isHovered ? 'shadow-md border-emerald-200' : 'shadow-sm border-gray-100'}
                `}>
                    <div className="flex flex-col sm:flex-row">
                        {/* Thumbnail / Visual Placeholder */}
                        <div className={`
                            w-full sm:w-24 h-24 sm:h-auto flex-shrink-0 flex items-center justify-center
                            ${statusBg}
                         `}>
                            {job.thumbnail ? (
                                <img src={job.thumbnail} alt="" className="w-full h-24 object-contain p-1.5" />
                            ) : (
                                <span className={`text-2xl font-bold opacity-40 ${job.status === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>
                                    {job.print_name ? job.print_name[0] : '?'}
                                </span>
                            )}
                        </div>

                        {/* Details */}
                        <div className="p-4 flex-grow flex flex-col justify-between">
                            <div className="flex justify-between items-start mb-2">
                                <div>
                                    <h4 className="font-bold text-gray-900 leading-tight text-lg group-hover:text-emerald-700 transition-colors">
                                        {job.print_name || 'Untitled Print'}
                                    </h4>
                                    <div className="flex items-center space-x-2 mt-1.5">
                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full capitalize ${statusBg} ${statusColor}`}>
                                            {job.status}
                                        </span>
                                        <span className="text-xs text-gray-400 flex items-center">
                                            <Clock size={12} className="mr-1" /> {new Date(job.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                </div>
                                <button className={`
                                    p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-emerald-600 transition-colors
                                    ${isHovered ? 'opacity-100' : 'opacity-0'}
                                `}>
                                    <ChevronRight size={18} />
                                </button>
                            </div>

                            {/* Meta Stats Row */}
                            <div className="flex items-center gap-4 mt-2 border-t border-gray-50 pt-3">
                                <div className="flex items-center text-xs font-medium text-gray-500">
                                    <Clock size={14} className="mr-1.5 text-gray-400" />
                                    {duration}
                                </div>
                                <div className="flex items-center text-xs font-medium text-gray-500">
                                    <Scale size={14} className="mr-1.5 text-gray-400" />
                                    {weight}
                                </div>
                                <div className="flex items-center text-xs font-medium text-gray-500">
                                    <Printer size={14} className="mr-1.5 text-gray-400" />
                                    PR-{job.printer}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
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

    return (
        <div className="space-y-4">
            {Object.entries(grouped).map(([date, dayJobs]) => (
                <div key={date} className="relative">
                    <div className="sticky top-0 z-20 bg-gray-50/95 backdrop-blur-sm py-2 mb-4 -mx-2 px-2 border-b border-gray-200/50 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Calendar size={16} className="text-emerald-600" />
                            <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wide">{date}</h3>
                        </div>
                        <span className="text-xs font-medium text-gray-400">{dayJobs.length} Prints</span>
                    </div>

                    <div className="pl-2">
                        {dayJobs.map((job, idx) => (
                            <TimelineItem
                                key={job.id}
                                job={job}
                                isFirst={idx === 0 && Object.keys(grouped).indexOf(date) === 0}
                                isLast={idx === dayJobs.length - 1 && Object.keys(grouped).indexOf(date) === Object.keys(grouped).length - 1}
                                onJobClick={onJobClick}
                            />
                        ))}
                    </div>
                </div>
            ))}

            {sortedJobs.length === 0 && (
                <div className="text-center py-16 text-gray-400 bg-white rounded-3xl border border-dashed border-gray-200">
                    <p className="font-medium">Your diary is waiting for its first story.</p>
                    <p className="text-sm mt-1">Start a print to begin your timeline.</p>
                </div>
            )}
        </div>
    );
};

export default Timeline;
