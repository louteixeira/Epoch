import React from 'react';
import type { Estimate } from '../api/endpoints';

const SOURCES: Record<Estimate['source'], { label: string; title: string; className: string }> = {
    METADATA: { label: 'From slicer', title: "Read from the slicer's own estimate in the file", className: 'bg-success/10 text-success' },
    GEOMETRY: { label: 'Quick estimate', title: "Worked out from the model's shape and print settings", className: 'bg-warning/10 text-warning' },
    MAKERWORLD: {
        label: 'From MakerWorld',
        title: "The designer's print profile, sliced for a Bambu printer; drop the sliced file here for your own numbers",
        className: 'bg-primary/10 text-primary',
    },
    SLICED: { label: 'Sliced by Epoch', title: 'Sliced by OrcaSlicer with your printer\'s settings and your spools', className: 'bg-success/10 text-success' },
};

// Where an estimate's numbers came from: the slicer, the model's shape, MakerWorld, or Epoch's own slice
const EstimateSourceBadge: React.FC<{ source: Estimate['source'] }> = ({ source }) => {
    const { label, title, className } = SOURCES[source];
    return (
        <span className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full ${className}`} title={title}>
            {label}
        </span>
    );
};

export default EstimateSourceBadge;
