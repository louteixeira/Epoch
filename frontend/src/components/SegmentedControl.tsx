import { useId } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

interface Segment<T> {
    value: T;
    label: React.ReactNode;
    // Names a segment whose label is only an icon, for its tooltip and screen readers
    title?: string;
}

interface SegmentedControlProps<T> {
    segments: Segment<T>[];
    value: T;
    onChange: (value: T) => void;
    className?: string;
}

// Picks one of a few views; the thumb slides to the chosen segment on a critically damped spring
function SegmentedControl<T extends string | number>({ segments, value, onChange, className }: SegmentedControlProps<T>) {
    const id = useId();
    return (
        <div role="tablist" className={cn('inline-flex p-0.5 rounded-[9px] bg-fill max-w-full overflow-x-auto', className)}>
            {segments.map(segment => {
                const selected = segment.value === value;
                return (
                    <button
                        key={segment.value}
                        role="tab"
                        aria-selected={selected}
                        aria-label={segment.title}
                        title={segment.title}
                        onClick={() => onChange(segment.value)}
                        className={cn(
                            'relative h-7 rounded-[7px] text-[13px] font-medium whitespace-nowrap active:scale-100',
                            segment.title ? 'px-2.5' : 'px-3.5',
                            selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {selected && (
                            <motion.span
                                layoutId={`segment-${id}`}
                                className="absolute inset-0 rounded-[7px] bg-segment shadow-raised"
                                transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
                            />
                        )}
                        <span className="relative">{segment.label}</span>
                    </button>
                );
            })}
        </div>
    );
}

export default SegmentedControl;
