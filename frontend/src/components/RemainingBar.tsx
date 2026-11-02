import React from 'react';
import { cn } from '@/lib/utils';
import { LOW_SPOOL_PERCENT, remainingPercent } from '@/lib/spools';

// How much is left on a spool, turning red when it runs low
const RemainingBar: React.FC<{ remaining: number; initial: number; className?: string }> = ({ remaining, initial, className }) => {
    const percentage = remainingPercent(remaining, initial);
    return (
        <div className={cn('h-1.5 w-full bg-fill rounded-full overflow-hidden', className)}>
            <div
                className={cn('h-full rounded-full', percentage < LOW_SPOOL_PERCENT ? 'bg-destructive' : 'bg-success')}
                style={{ width: `${percentage}%` }}
            />
        </div>
    );
};

export default RemainingBar;
