import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog"

interface DeleteConfirmationModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    message: string;
    warningMessage?: string;
    loading?: boolean;
    error?: string;
}

const DeleteConfirmationModal: React.FC<DeleteConfirmationModalProps> = ({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    warningMessage,
    loading = false,
    error,
}) => {
    return (
        <AlertDialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <AlertDialogContent className="w-full max-w-sm sm:max-w-sm p-6 gap-0">
                <AlertDialogHeader className="place-items-center text-center sm:group-data-[size=default]/alert-dialog-content:place-items-center sm:group-data-[size=default]/alert-dialog-content:text-center gap-2">
                    <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mb-1">
                        <Trash2 size={22} />
                    </div>
                    <AlertDialogTitle className="text-lg font-semibold m-0">{title}</AlertDialogTitle>
                    <AlertDialogDescription className="text-muted-foreground text-sm leading-relaxed m-0">
                        {message}
                    </AlertDialogDescription>
                </AlertDialogHeader>

                {warningMessage && (
                    <div className="flex items-start gap-2.5 p-3 mt-4 bg-warning/10 rounded-xl text-warning text-xs leading-normal font-medium">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                        <span>{warningMessage}</span>
                    </div>
                )}

                {error && (
                    <p className="text-xs text-destructive font-medium mt-3 text-center">{error}</p>
                )}

                <AlertDialogFooter className="flex flex-row gap-3 mt-6 m-0 p-0">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        className="flex-1 h-11 bg-fill hover:bg-fill-strong disabled:opacity-50 text-foreground font-medium rounded-xl text-[15px]"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={loading}
                        className="flex-1 h-11 bg-destructive hover:bg-destructive/90 disabled:opacity-50 text-white font-semibold rounded-xl flex justify-center items-center text-[15px]"
                    >
                        {loading ? (
                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                            'Delete'
                        )}
                    </button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

export default DeleteConfirmationModal;
