import React from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { THUMBS_DOWN, THUMBS_UP } from '../api/endpoints';
import { cn } from '@/lib/utils';

interface VerdictButtonsProps {
    // The job's rating: 5 is 👍, 1 is 👎, anything else neither
    value: number | null;
    onChange: (rating: number) => void;
    disabled?: boolean;
}

const CHOICES = [
    { rating: THUMBS_UP, icon: ThumbsUp, label: 'Came out well', on: 'bg-success/15 text-success' },
    { rating: THUMBS_DOWN, icon: ThumbsDown, label: 'Came out wrong', on: 'bg-destructive/15 text-destructive' },
] as const;

// 👍 or 👎 for how a print came out; the chosen one is tinted
const VerdictButtons: React.FC<VerdictButtonsProps> = ({ value, onChange, disabled }) => (
    <div className="flex items-center gap-1.5 shrink-0">
        {CHOICES.map(({ rating, icon: Icon, label, on }) => {
            const chosen = value === rating;
            return (
                <button
                    key={rating}
                    type="button"
                    onClick={() => onChange(rating)}
                    disabled={disabled}
                    title={label}
                    aria-label={label}
                    aria-pressed={chosen}
                    className={cn(
                        'w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-50',
                        chosen ? on : 'bg-fill text-muted-foreground hover:bg-fill-strong hover:text-foreground',
                    )}
                >
                    <Icon size={15} strokeWidth={2} />
                </button>
            );
        })}
    </div>
);

export default VerdictButtons;
