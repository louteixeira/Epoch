import React from 'react';
import type { Estimate } from '../api/endpoints';

// Whether an estimate came from the slicer's own numbers or from the model's shape
const EstimateSourceBadge: React.FC<{ source: Estimate['source'] }> = ({ source }) => {
    const shape = source === 'GEOMETRY';
    return (
        <span
            className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full
                ${shape ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success'}`}
            title={shape
                ? "Worked out from the model's shape and print settings"
                : "Read from the slicer's own estimate in the file"}
        >
            {shape ? 'Quick estimate' : 'From slicer'}
        </span>
    );
};

export default EstimateSourceBadge;
