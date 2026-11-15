import React from 'react';
import type { PrinterLive } from '../api/endpoints';
import { formatDuration } from '@/lib/estimates';
import { cn } from '@/lib/utils';

// A print under way: how far along it is, which layer, and how long it has left
const LiveProgress: React.FC<{ live: PrinterLive; className?: string }> = ({ live, className }) => {
    const percent = Math.round((live.progress ?? 0) * 100);
    const paused = live.state === 'paused';
    const details = [
        live.layer && live.total_layers ? `Layer ${live.layer} of ${live.total_layers}` : null,
        paused ? 'Paused' : live.remaining_seconds ? `${formatDuration(live.remaining_seconds)} left` : null,
    ].filter(Boolean);
    return (
        <div className={cn('space-y-1.5', className)}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className={cn('truncate', paused ? 'text-warning font-medium' : 'text-muted-foreground')}>{details.join(' · ')}</span>
                <span className="shrink-0 font-medium text-foreground tabular-nums">{percent}%</span>
            </div>
            <div className="h-1.5 w-full bg-fill rounded-full overflow-hidden">
                <div className={cn('h-full rounded-full', paused ? 'bg-warning' : 'bg-primary')} style={{ width: `${percent}%` }} />
            </div>
        </div>
    );
};

export default LiveProgress;
