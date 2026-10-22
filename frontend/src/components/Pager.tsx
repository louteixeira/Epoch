import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Room the pager takes below a list: the gap above it and itself
export const PAGER_HEIGHT = 100;

interface PagerProps {
    page: number;
    totalPages: number;
    disabled?: boolean;
    onChange: (page: number) => void;
}

const buttonClass = "p-2 rounded-full text-primary hover:bg-fill disabled:text-subtle disabled:bg-transparent disabled:cursor-not-allowed";

// Floats at the foot of the screen while its list scrolls under it, so it's always in the same place
const Pager: React.FC<PagerProps> = ({ page, totalPages, disabled, onChange }) => {
    if (totalPages <= 1) return null;

    return (
        <div className="sticky bottom-0 z-20 flex justify-center py-3 pointer-events-none">
            <nav aria-label="Pages" className="pointer-events-auto flex items-center gap-2 p-1.5 rounded-full material shadow-raised">
                <button
                    onClick={() => onChange(page - 1)}
                    disabled={disabled || page <= 1}
                    aria-label="Previous page"
                    title="Previous page"
                    className={buttonClass}
                >
                    <ChevronLeft size={18} />
                </button>
                <span className="px-1 text-[13px] font-medium text-muted-foreground tabular-nums">Page {page} of {totalPages}</span>
                <button
                    onClick={() => onChange(page + 1)}
                    disabled={disabled || page >= totalPages}
                    aria-label="Next page"
                    title="Next page"
                    className={buttonClass}
                >
                    <ChevronRight size={18} />
                </button>
            </nav>
        </div>
    );
};

export default Pager;
