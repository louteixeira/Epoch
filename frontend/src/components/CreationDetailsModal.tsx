import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Clock, Scale, Calendar, CheckCircle, XCircle, AlertCircle, Printer as PrinterIcon, Droplet, FileText } from 'lucide-react';
import type { PrintJob } from '../api/endpoints';

interface CreationDetailsModalProps {
    isOpen: boolean;
    onClose: () => void;
    job: PrintJob | null;
}

const AnimatedCounter = ({ value, suffix = '' }: { value: number, suffix?: string }) => {
    const [count, setCount] = useState(0);

    useEffect(() => {
        let start = 0;
        const end = value;
        if (start === end) {
            setCount(end);
            return;
        }
        
        const duration = 1500;
        const incrementTime = 30;
        const steps = duration / incrementTime;
        const stepValue = end / steps;

        const timer = setInterval(() => {
            start += stepValue;
            if (start >= end) {
                clearInterval(timer);
                setCount(end);
            } else {
                setCount(Math.floor(start));
            }
        }, incrementTime);

        return () => clearInterval(timer);
    }, [value]);

    return <span>{count}{suffix}</span>;
};

const formatDuration = (seconds: number | null) => {
    if (!seconds) return '0h 0m';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
};

const CreationDetailsModal: React.FC<CreationDetailsModalProps> = ({ isOpen, onClose, job }) => {
    if (!job) return null;

    const title = job.print_name || 'Untitled Print';
    const firstLetter = title[0]?.toUpperCase() || '?';
    
    const statusConfig = {
        success: { icon: CheckCircle, color: 'text-emerald-500', bg: 'bg-emerald-500/10', label: 'Success' },
        failed: { icon: XCircle, color: 'text-red-500', bg: 'bg-red-500/10', label: 'Failed' },
        cancelled: { icon: AlertCircle, color: 'text-amber-500', bg: 'bg-amber-500/10', label: 'Cancelled' },
        printing: { icon: Clock, color: 'text-blue-500', bg: 'bg-blue-500/10', label: 'Printing' }
    };
    
    const status = statusConfig[job.status] || statusConfig.success;
    const StatusIcon = status.icon;

    // Fallbacks for spool and printer
    const printerName = job.printer_name || 'Unknown Printer';
    const spoolName = job.spool_name || 'Unknown Material';
    const spoolMaterial = job.spool_material || 'PLA';
    const spoolColorHex = job.spool_color_hex || '#9CA3AF'; // Gray fallback

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
                    {/* Backdrop */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
                    />

                    {/* Modal Content */}
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        transition={{ type: "spring", damping: 25, stiffness: 300 }}
                        onClick={(e) => e.stopPropagation()}
                        className="relative w-full max-w-5xl bg-white shadow-2xl rounded-3xl overflow-hidden flex flex-col md:flex-row z-10"
                    >
                        {/* Close Button */}
                        <button
                            onClick={onClose}
                            className="absolute top-4 right-4 z-20 p-2 text-slate-400 bg-white/80 backdrop-blur-md rounded-full hover:bg-slate-100 hover:text-slate-700 transition-all shadow-sm"
                        >
                            <X size={20} />
                        </button>

                        {/* Left: Image Placeholder Area */}
                        <div className="w-full md:w-[45%] bg-gradient-to-br from-slate-100 to-slate-200 p-8 flex flex-col items-center justify-center min-h-[300px] md:min-h-[500px] relative overflow-hidden">
                            {/* Abstract decorative shapes */}
                            <div className="absolute top-0 left-0 w-full h-full opacity-30 pointer-events-none">
                                <div className="absolute top-[-10%] left-[-10%] w-64 h-64 rounded-full bg-white blur-3xl mix-blend-overlay"></div>
                                <div className="absolute bottom-[-10%] right-[-10%] w-64 h-64 rounded-full bg-slate-300 blur-3xl mix-blend-multiply"></div>
                            </div>

                            <motion.div 
                                initial={{ scale: 0.8, opacity: 0, rotate: -5 }}
                                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                                transition={{ delay: 0.15, type: "spring", bounce: 0.4 }}
                                className="w-48 h-48 bg-white rounded-3xl shadow-xl flex items-center justify-center text-8xl font-black text-slate-300 z-10 border-4 border-white/50 backdrop-blur-sm"
                            >
                                {firstLetter}
                            </motion.div>
                            
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.3 }}
                                className={`mt-8 px-4 py-2 rounded-full flex items-center gap-2 font-semibold text-sm backdrop-blur-md ${status.bg} ${status.color}`}
                            >
                                <StatusIcon size={18} />
                                {status.label}
                            </motion.div>
                        </div>

                        {/* Right: Details & Stats */}
                        <div className="w-full md:w-[55%] p-8 md:p-10 flex flex-col h-full bg-white">
                            <motion.div
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.1 }}
                            >
                                <h2 className="text-3xl font-extrabold text-slate-900 tracking-tight leading-tight">
                                    {title}
                                </h2>
                                <div className="flex items-center text-slate-500 mt-3 text-sm font-medium">
                                    <Calendar size={16} className="mr-2 opacity-70" />
                                    {new Date(job.started_at).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                                </div>
                            </motion.div>

                            <div className="w-full h-px bg-slate-100 my-8"></div>

                            {/* Info Grid */}
                            <motion.div 
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ delay: 0.2 }}
                                className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8"
                            >
                                {/* Printer Info */}
                                <div className="flex items-start gap-4 p-4 rounded-2xl bg-slate-50/80 border border-slate-100 transition-colors hover:bg-slate-50">
                                    <div className="p-2.5 bg-white rounded-xl shadow-sm text-slate-500">
                                        <PrinterIcon size={20} />
                                    </div>
                                    <div>
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Printer</p>
                                        <p className="text-sm font-semibold text-slate-700">{printerName}</p>
                                    </div>
                                </div>

                                {/* Filament Info */}
                                <div className="flex items-start gap-4 p-4 rounded-2xl bg-slate-50/80 border border-slate-100 transition-colors hover:bg-slate-50">
                                    <div className="p-2.5 bg-white rounded-xl shadow-sm flex items-center justify-center">
                                        <div 
                                            className="w-5 h-5 rounded-full shadow-inner ring-2 ring-white" 
                                            style={{ backgroundColor: spoolColorHex }}
                                        />
                                    </div>
                                    <div>
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Filament</p>
                                        <p className="text-sm font-semibold text-slate-700">
                                            {spoolMaterial} <span className="text-slate-500 font-normal">({spoolName})</span>
                                        </p>
                                    </div>
                                </div>

                                {/* File Info */}
                                <div className="flex items-start gap-4 p-4 rounded-2xl bg-slate-50/80 border border-slate-100 sm:col-span-2 transition-colors hover:bg-slate-50">
                                    <div className="p-2.5 bg-white rounded-xl shadow-sm text-slate-500">
                                        <FileText size={20} />
                                    </div>
                                    <div className="overflow-hidden">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Source File</p>
                                        <p className="text-sm font-medium text-slate-600 truncate font-mono bg-white px-2 py-1 rounded inline-block border border-slate-200">
                                            {job.filename || 'Unknown'}
                                        </p>
                                    </div>
                                </div>
                            </motion.div>

                            <div className="mt-auto">
                                <h3 className="text-sm font-bold text-slate-900 mb-4 uppercase tracking-wide">Print Statistics</h3>
                                <div className="grid grid-cols-2 gap-4">
                                    <motion.div 
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: 0.4, type: "spring" }}
                                        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 p-5 sm:p-6 text-white shadow-lg shadow-blue-500/20"
                                    >
                                        <div className="absolute top-0 right-0 p-4 opacity-20">
                                            <Clock size={48} />
                                        </div>
                                        <p className="text-blue-100 text-sm font-medium mb-1 relative z-10">Total Duration</p>
                                        <div className="text-3xl font-black relative z-10 tracking-tight">
                                            {formatDuration(job.duration_seconds)}
                                        </div>
                                    </motion.div>

                                    <motion.div 
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: 0.5, type: "spring" }}
                                        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 p-5 sm:p-6 text-white shadow-lg shadow-teal-500/20"
                                    >
                                        <div className="absolute top-0 right-0 p-4 opacity-20">
                                            <Scale size={48} />
                                        </div>
                                        <p className="text-emerald-100 text-sm font-medium mb-1 relative z-10">Material Used</p>
                                        <div className="text-3xl font-black relative z-10 flex items-baseline tracking-tight">
                                            <AnimatedCounter value={job.material_used_g || 0} />
                                            <span className="text-lg font-bold ml-1 opacity-80">g</span>
                                        </div>
                                    </motion.div>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default CreationDetailsModal;
