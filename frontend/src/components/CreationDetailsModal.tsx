import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Clock, Scale, Calendar, CheckCircle, XCircle, AlertCircle, Printer as PrinterIcon, FileText, Coins, Sparkles } from 'lucide-react';
import { api } from '../api/endpoints';
import type { PrintJob, Spool } from '../api/endpoints';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

interface CreationDetailsModalProps {
    isOpen: boolean;
    onClose: () => void;
    job: PrintJob | null;
    onUpdate?: (updatedJob: PrintJob) => void;
}

const formatDuration = (seconds: number | null) => {
    if (!seconds) return '0h 0m';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
};

const CreationDetailsModal: React.FC<CreationDetailsModalProps> = ({ isOpen, onClose, job, onUpdate }) => {
    const [spools, setSpools] = useState<Spool[]>([]);
    const [updating, setUpdating] = useState(false);

    useEffect(() => {
        if (isOpen) {
            api.getSpools().then(setSpools).catch(console.error);
        }
    }, [isOpen]);

    const handleSpoolChange = async (spoolId: number | null) => {
        if (!job) return;
        setUpdating(true);
        try {
            const updated = await api.updatePrintJob(job.id, { spool: spoolId });
            if (onUpdate) {
                onUpdate(updated);
            }
        } catch (err) {
            console.error("Failed to update print job spool", err);
            alert("Failed to update spool. Check console.");
        } finally {
            setUpdating(false);
        }
    };

    const handleAutoDetectSpool = async () => {
        if (!job) return;
        setUpdating(true);
        try {
            const res = await api.detectSpoolFromGcode(job.id);
            if (res.status === 'success') {
                alert(res.message);
                if (onUpdate) {
                    onUpdate(res.job);
                }
            } else {
                alert(res.message || "Failed to auto-detect spool.");
            }
        } catch (err: any) {
            const errorMsg = err.response?.data?.message || err.message || "Auto-detection failed.";
            console.error("Auto-detect spool failed", err);
            alert(errorMsg);
        } finally {
            setUpdating(false);
        }
    };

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
        <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <DialogContent className="max-w-5xl sm:max-w-5xl p-0 overflow-hidden bg-transparent border-none shadow-none [&>button]:hidden">
                <DialogTitle className="sr-only">{title} Details</DialogTitle>
                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: "spring", damping: 25, stiffness: 300 }}
                    className="relative w-full bg-white shadow-2xl rounded-3xl overflow-hidden flex flex-col md:flex-row z-10"
                >
                    {/* Close Button */}
                    <button
                        onClick={onClose}
                        className="absolute top-4 right-4 z-20 p-2 text-slate-400 bg-white/80 backdrop-blur-md rounded-full hover:bg-slate-100 hover:text-slate-700 transition-all shadow-sm cursor-pointer"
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
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-center mb-1">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Filament</p>
                                        <button
                                            type="button"
                                            disabled={updating || !job.printer}
                                            onClick={handleAutoDetectSpool}
                                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer transition-colors"
                                            title="Scan printer G-code for filament properties"
                                        >
                                            <Sparkles size={11} /> Auto-Detect
                                        </button>
                                    </div>
                                    {updating ? (
                                        <p className="text-sm font-semibold text-slate-500 animate-pulse">Updating...</p>
                                    ) : (
                                        <select
                                            value={job.spool || ''}
                                            onChange={(e) => handleSpoolChange(e.target.value ? Number(e.target.value) : null)}
                                            className="text-sm font-semibold text-slate-700 bg-transparent border-0 border-b border-dashed border-slate-300 hover:border-slate-500 focus:border-blue-500 focus:ring-0 p-0 pr-6 outline-none cursor-pointer transition-all max-w-full truncate"
                                        >
                                            <option value="">-- Unassigned --</option>
                                            {spools.map(s => (
                                                <option key={s.id} value={s.id}>
                                                    {s.color_name} {s.material} ({s.brand})
                                                </option>
                                            ))}
                                        </select>
                                    )}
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

                            {/* Cost Breakdown Info */}
                            {job.cost && (
                                <div className="flex items-start gap-4 p-4 rounded-2xl bg-slate-50/80 border border-slate-100 sm:col-span-2 transition-colors hover:bg-slate-50">
                                    <div className="p-2.5 bg-white rounded-xl shadow-sm text-slate-500">
                                        <Coins size={20} />
                                    </div>
                                    <div className="flex-1">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Cost Breakdown</p>
                                        <div className="grid grid-cols-2 gap-4 text-sm font-medium">
                                            <div className="flex justify-between text-slate-600 bg-white/55 px-3 py-2 rounded-xl border border-slate-200/50">
                                                <span>Filament:</span>
                                                <span className="font-bold text-slate-900">€{job.cost.filament_cost.toFixed(2)}</span>
                                            </div>
                                            <div className="flex justify-between text-slate-600 bg-white/55 px-3 py-2 rounded-xl border border-slate-200/50">
                                                <span>Electricity:</span>
                                                <span className="font-bold text-slate-900">€{job.cost.electricity_cost.toFixed(2)}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </motion.div>

                        <div className="mt-auto">
                            <h3 className="text-sm font-bold text-slate-900 mb-4 uppercase tracking-wide">Print Statistics</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <motion.div
                                    initial={{ opacity: 0, y: 15 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: 0.3 }}
                                    className="p-4 rounded-2xl bg-slate-50 border border-slate-100/80 flex flex-col justify-between hover:bg-slate-100/50 transition-colors"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Duration</span>
                                        <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg">
                                            <Clock size={16} />
                                        </div>
                                    </div>
                                    <div className="text-2xl font-extrabold text-slate-800 tracking-tight mt-3">
                                        {formatDuration(job.duration_seconds)}
                                    </div>
                                </motion.div>

                                <motion.div
                                    initial={{ opacity: 0, y: 15 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: 0.4 }}
                                    className="p-4 rounded-2xl bg-slate-50 border border-slate-100/80 flex flex-col justify-between hover:bg-slate-100/50 transition-colors"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Material Used</span>
                                        <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
                                            <Scale size={16} />
                                        </div>
                                    </div>
                                    <div className="text-2xl font-extrabold text-slate-800 tracking-tight mt-3 flex items-baseline">
                                        <span>{job.material_used_g || 0}</span>
                                        <span className="text-xs font-semibold text-slate-500 ml-0.5">g</span>
                                    </div>
                                </motion.div>

                                <motion.div
                                    initial={{ opacity: 0, y: 15 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: 0.5 }}
                                    className="p-4 rounded-2xl bg-slate-50 border border-slate-100/80 flex flex-col justify-between hover:bg-slate-100/50 transition-colors"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Cost</span>
                                        <div className="p-1.5 bg-violet-50 text-violet-600 rounded-lg">
                                            <Coins size={16} />
                                        </div>
                                    </div>
                                    <div className="text-2xl font-extrabold text-slate-800 tracking-tight mt-3 flex items-baseline">
                                        <span className="text-sm font-semibold text-slate-500 mr-0.5">€</span>
                                        <span>{(job.cost?.total_cost ?? 0).toFixed(2)}</span>
                                    </div>
                                </motion.div>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </DialogContent>
        </Dialog>
    );
};

export default CreationDetailsModal;
