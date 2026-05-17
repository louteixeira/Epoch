import React from 'react';
import type { Spool } from '../types';
import { Package, Droplet } from 'lucide-react';

interface Props {
    spool: Spool;
}

const SpoolCard: React.FC<Props> = ({ spool }) => {
    // Calculate percentage for progress bar
    const percentage = Math.min(100, (spool.remaining_weight / spool.initial_weight_grams) * 100);

    // Determine status color
    let statusColor = 'bg-green-500';
    if (percentage < 20) statusColor = 'bg-red-500';
    else if (percentage < 50) statusColor = 'bg-yellow-500';

    return (
        <div className="bg-gray-800 rounded-xl p-4 shadow-lg border border-gray-700 flex flex-col gap-3 relative overflow-hidden group">
            {/* Color Band */}
            <div
                className="absolute top-0 left-0 w-2 h-full"
                style={{ backgroundColor: spool.color_hex }}
            />

            <div className="pl-4 flex justify-between items-start">
                <div>
                    <h3 className="text-white font-bold text-lg">{spool.brand || 'Generic'}</h3>
                    <div className="flex items-center gap-2 text-gray-400 text-sm">
                        <span className="px-2 py-0.5 rounded bg-gray-700 text-xs font-mono">{spool.material}</span>
                        <span>{spool.color_name}</span>
                    </div>
                </div>
                <div className="text-right">
                    <span className="text-2xl font-bold text-white">{Math.round(spool.remaining_weight)}</span>
                    <span className="text-xs text-gray-500 block">grams left</span>
                </div>
            </div>

            {/* Progress Bar */}
            <div className="pl-4 w-full">
                <div className="h-2 w-full bg-gray-900 rounded-full overflow-hidden">
                    <div
                        className={`h-full ${statusColor} transition-all duration-500`}
                        style={{ width: `${percentage}%` }}
                    />
                </div>
            </div>

            {/* Details Footer */}
            <div className="pl-4 pt-2 mt-auto border-t border-gray-700 flex justify-between items-center text-xs text-gray-500">
                <div className="flex gap-2">
                    <div className="flex items-center gap-1">
                        <Package size={12} />
                        <span>{spool.initial_weight_grams}g init</span>
                    </div>
                    <div className="flex items-center gap-1">
                        <Droplet size={12} />
                        <span>{spool.used_weight_grams}g used</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SpoolCard;
