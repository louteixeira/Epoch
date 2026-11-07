import React from 'react';

// A titled group of rows, separated by hairlines, as in an inset grouped list
export const Section = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => (
    <section>
        <div className="flex items-center justify-between px-4 mb-1.5">
            <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
            {action}
        </div>
        <div className="bg-fill rounded-xl divide-y divide-border">{children}</div>
    </section>
);

// A label on the left and its value on the right
export const Row = ({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) => (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground shrink-0">
            <Icon size={15} className="text-subtle" />
            {label}
        </span>
        <span className="font-medium text-foreground truncate tabular-nums">{children}</span>
    </div>
);
