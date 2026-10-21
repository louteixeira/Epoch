import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Room the pager takes below a list: the gap above it and itself
export const PAGER_HEIGHT = 90;

interface PagerProps {
    page: number;
    totalPages: number;
    disabled?: boolean;
    onChange: (page: number) => void;
}

const buttonClass = "p-2 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

// Stays at the foot of the screen while its list scrolls, so it's always in the same place
const Pager: React.FC<PagerProps> = ({ page, totalPages, disabled, onChange }) => {
    if (totalPages <= 1) return null;

    return (
        <nav aria-label="Pages" className="sticky bottom-0 z-20 flex items-center justify-center gap-4 py-3 bg-gray-50/95 backdrop-blur-sm">
            <button
                onClick={() => onChange(page - 1)}
                disabled={disabled || page <= 1}
                aria-label="Previous page"
                title="Previous page"
                className={buttonClass}
            >
                <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-medium text-gray-500 tabular-nums">Page {page} of {totalPages}</span>
            <button
                onClick={() => onChange(page + 1)}
                disabled={disabled || page >= totalPages}
                aria-label="Next page"
                title="Next page"
                className={buttonClass}
            >
                <ChevronRight size={16} />
            </button>
        </nav>
    );
};

export default Pager;
