import React from 'react';
import { X } from 'lucide-react';

interface CloseButtonProps {
    onClick: () => void;
    disabled?: boolean;
    className?: string;
}

// Closes a sheet; the same small filled circle on every sheet
export const CloseButton: React.FC<CloseButtonProps> = ({ onClick, disabled, className = '' }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label="Close"
        className={`w-7 h-7 shrink-0 rounded-full bg-fill hover:bg-fill-strong text-muted-foreground flex items-center justify-center ${className}`}
    >
        <X size={15} strokeWidth={2.5} />
    </button>
);

interface SheetHeaderProps {
    title: React.ReactNode;
    onClose: () => void;
    disabled?: boolean;
}

// A sheet's title with its close button, which sits in the same corner on every sheet
const SheetHeader: React.FC<SheetHeaderProps> = ({ title, onClose, disabled }) => (
    <div className="flex items-center justify-between gap-4 px-6 pt-5 pb-1">
        <h2 className="text-xl font-semibold">{title}</h2>
        <CloseButton onClick={onClose} disabled={disabled} />
    </div>
);

export default SheetHeader;
