import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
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
            <AlertDialogContent className="bg-white rounded-2xl w-full max-w-md sm:max-w-md border border-gray-100 shadow-2xl overflow-hidden p-0 gap-0">
                <AlertDialogHeader className="p-5 border-b border-gray-100 flex flex-row justify-between items-center space-y-0">
                    <AlertDialogTitle className="text-xl font-bold text-gray-900 m-0">{title}</AlertDialogTitle>
                    <button 
                        onClick={onClose} 
                        className="text-gray-400 hover:text-gray-600 transition-colors cursor-pointer" 
                        disabled={loading}
                    >
                        <X size={20} />
                    </button>
                </AlertDialogHeader>

                <div className="p-6 space-y-4">
                    <AlertDialogDescription className="text-gray-600 text-sm leading-relaxed m-0">
                        {message}
                    </AlertDialogDescription>
                    
                    {warningMessage && (
                        <div className="flex items-start gap-3 p-3.5 bg-amber-50 rounded-xl border border-amber-100 text-amber-800 text-xs leading-normal font-medium">
                            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                            <span>{warningMessage}</span>
                        </div>
                    )}

                    {error && (
                        <p className="text-xs text-red-500 font-semibold">{error}</p>
                    )}

                    <AlertDialogFooter className="flex flex-row gap-3 mt-6 sm:space-x-0">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="flex-1 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-700 font-bold py-2.5 rounded-xl transition-all active:scale-[0.98] cursor-pointer text-sm m-0"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={onConfirm}
                            disabled={loading}
                            className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl transition-all shadow-md hover:shadow-lg active:scale-[0.98] flex justify-center items-center cursor-pointer text-sm m-0"
                        >
                            {loading ? (
                                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                                'Delete'
                            )}
                        </button>
                    </AlertDialogFooter>
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
};

export default DeleteConfirmationModal;
