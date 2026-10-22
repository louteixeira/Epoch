import React from 'react';

interface StatTileProps {
    icon: React.ElementType;
    label: string;
    children: React.ReactNode;
}

// A headline number with a small blue label above it
const StatTile: React.FC<StatTileProps> = ({ icon: Icon, label, children }) => (
    <div className="p-3 rounded-xl bg-fill min-w-0">
        <div className="flex items-center gap-1 text-xs font-medium text-primary">
            <Icon size={13} />
            {label}
        </div>
        <div className="text-lg font-semibold text-foreground mt-1 tabular-nums truncate">{children}</div>
    </div>
);

export default StatTile;
