import React from 'react';
import type { CostBreakdown } from '../api/endpoints';
import Money from '@/components/Money';

interface CostSummaryProps {
    cost: CostBreakdown;
    // A line below the split, such as what the total includes
    note?: React.ReactNode;
}

// What a print cost, as the headline of its sheet: the total large, what it's made of below
const CostSummary: React.FC<CostSummaryProps> = ({ cost, note }) => (
    <div className="p-4 rounded-xl bg-primary/10">
        <div className="text-[13px] font-medium text-primary">Cost</div>
        <div className="text-4xl font-bold tracking-tight text-foreground tabular-nums mt-0.5"><Money amount={cost.total_cost} /></div>
        <div className="text-[13px] text-muted-foreground tabular-nums mt-1">
            <Money amount={cost.filament_cost} /> filament · <Money amount={cost.electricity_cost} /> electricity
        </div>
        {note && <div className="text-xs text-muted-foreground mt-1">{note}</div>}
    </div>
);

export default CostSummary;
