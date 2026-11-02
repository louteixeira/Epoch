import React, { useEffect, useState } from 'react';
import { X, Clock, Scale, CheckCircle, XCircle, AlertCircle, Printer as PrinterIcon, FileText, Coins, Sparkles, Pencil } from 'lucide-react';
import { api } from '../api/endpoints';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { PrintJob, Spool, PrintJobSpoolItem } from '../api/endpoints';
import { UNKNOWN_COLOR, filamentName } from '@/lib/utils';
import { CloseButton } from './SheetHeader';
import StatTile from './StatTile';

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
    const [localSpools, setLocalSpools] = useState<PrintJobSpoolItem[]>([]);
    const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const [renaming, setRenaming] = useState(false);
    const [renameError, setRenameError] = useState('');

    const handleRename = async (name: string) => {
        setRenaming(false);
        setRenameError('');
        const newName = name.trim();
        if (!job || !newName || newName === job.print_name) return;
        try {
            const updated = await api.updatePrintJob(job.id, { print_name: newName });
            if (onUpdate) onUpdate(updated);
        } catch (err) {
            console.error("Failed to rename print", err);
            setRenameError("Failed to rename the print.");
        }
    };

    useEffect(() => {
        if (isOpen) {
            setRenaming(false);
            setRenameError('');
            setStatusMsg(null);
            api.getSpools().then(setSpools).catch(console.error);
        }
    }, [isOpen]);

    useEffect(() => {
        if (job) {
            setLocalSpools(job.spools ? [...job.spools] : []);
        }
    }, [job]);

    const handleAutoDetectSpool = async () => {
        if (!job) return;
        setUpdating(true);
        setStatusMsg(null);
        try {
            const res = await api.detectSpoolFromGcode(job.id);
            // Without a match the job still comes back, with its filament recorded as unassigned
            setStatusMsg({ type: res.status === 'success' ? 'success' : 'error', text: res.message });
            if (res.job) {
                setLocalSpools(res.job.spools ? [...res.job.spools] : []);
                if (onUpdate) {
                    onUpdate(res.job);
                }
            }
        } catch (err: any) {
            const errorMsg = err.response?.data?.message || err.message || "Auto-detection failed.";
            console.error("Auto-detect spool failed", err);
            setStatusMsg({ type: 'error', text: errorMsg });
        } finally {
            setUpdating(false);
        }
    };

    const handleAddSpoolLocal = (spoolId: number) => {
        const spoolObj = spools.find(s => s.id === spoolId);
        if (!spoolObj) return;
        const newItem: PrintJobSpoolItem = {
            id: -Date.now() - Math.floor(Math.random() * 1000),
            spool: spoolId,
            spool_name: spoolObj.color_name,
            spool_material: spoolObj.material,
            spool_color_hex: spoolObj.color_hex,
            spool_brand: spoolObj.brand,
            slicer_material: '',
            slicer_color: '',
            suggested_spool: null,
            material_used_g: localSpools.length === 0 ? (job?.material_used_g || 0) : 0,
        };
        setLocalSpools(prev => [...prev, newItem]);
    };

    // Gives filament the G-code listed its spool
    const handleAssignSpoolLocal = (itemId: number, spoolId: number) => {
        const spoolObj = spools.find(s => s.id === spoolId);
        if (!spoolObj) return;
        setLocalSpools(prev => prev.map(item => item.id === itemId ? {
            ...item,
            spool: spoolId,
            spool_name: spoolObj.color_name,
            spool_material: spoolObj.material,
            spool_color_hex: spoolObj.color_hex,
            spool_brand: spoolObj.brand,
        } : item));
    };

    const handleRemoveSpoolLocal = (itemId: number) => {
        setLocalSpools(prev => prev.filter(item => item.id !== itemId));
    };

    const handleUpdateWeightLocal = (itemId: number, weight: number) => {
        setLocalSpools(prev => prev.map(item => item.id === itemId ? { ...item, material_used_g: weight } : item));
    };

    const handleSaveAllChanges = async () => {
        if (!job) return;
        setUpdating(true);
        setStatusMsg(null);
        try {
            const res = await api.savePrintJobSpools(
                job.id,
                localSpools.map(s => ({ item_id: s.id, spool_id: s.spool, material_used_g: s.material_used_g })),
            );
            if (onUpdate && res.job) {
                onUpdate(res.job);
                setLocalSpools(res.job.spools ? [...res.job.spools] : []);
            }
        } catch (err) {
            console.error("Failed to save spool changes", err);
            setStatusMsg({ type: 'error', text: "Failed to save changes." });
        } finally {
            setUpdating(false);
        }
    };

    if (!job) return null;

    const title = job.print_name || 'Untitled Print';
    const firstLetter = title[0]?.toUpperCase() || '?';

    const statusConfig = {
        success: { icon: CheckCircle, color: 'text-success', bg: 'bg-success/10', label: 'Success' },
        failed: { icon: XCircle, color: 'text-destructive', bg: 'bg-destructive/10', label: 'Failed' },
        cancelled: { icon: AlertCircle, color: 'text-warning', bg: 'bg-warning/10', label: 'Cancelled' },
        printing: { icon: Clock, color: 'text-primary', bg: 'bg-primary/10', label: 'Printing' }
    };

    const status = statusConfig[job.status] || statusConfig.success;
    const StatusIcon = status.icon;

    // Fallbacks for spool and printer
    const printerName = job.printer_name || 'Unknown Printer';

    const assignedSpoolIds = new Set(localSpools.map(item => item.spool));
    const availableSpools = spools.filter(s => !assignedSpoolIds.has(s.id));
    const hasUnsavedChanges = (() => {
        const original = job?.spools || [];
        if (localSpools.length !== original.length) return true;
        for (const item of localSpools) {
            const origItem = original.find(o => o.id === item.id);
            if (!origItem || origItem.spool !== item.spool || origItem.material_used_g !== item.material_used_g) return true;
        }
        return false;
    })();

    return (
        <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <DialogContent showCloseButton={false} className="max-w-4xl sm:max-w-4xl p-0 gap-0 overflow-hidden max-h-[calc(100dvh-2rem)]">
                <DialogTitle className="sr-only">{title} Details</DialogTitle>
                <CloseButton onClick={onClose} className="absolute top-4 right-4 z-20" />

                <div className="flex flex-col md:flex-row min-h-0 overflow-y-auto">
                    {/* Preview */}
                    <div className="md:w-[42%] shrink-0 bg-fill p-8 flex flex-col items-center justify-center gap-6 min-h-[260px]">
                        <div className="w-full max-w-64 aspect-square flex items-center justify-center text-8xl font-semibold text-subtle">
                            {job.thumbnail ? <img src={job.thumbnail} alt="" className="w-full h-full object-contain" /> : firstLetter}
                        </div>
                        <div className={`px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium text-sm ${status.bg} ${status.color}`}>
                            <StatusIcon size={16} />
                            {status.label}
                        </div>
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0 p-6 md:p-8 space-y-6">
                        <div className="pr-8">
                            {renaming ? (
                                <input
                                    autoFocus
                                    defaultValue={title}
                                    onBlur={(e) => handleRename(e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') e.currentTarget.blur();
                                        if (e.key === 'Escape') {
                                            // Cancels the rename only, not the whole dialog
                                            e.stopPropagation();
                                            e.currentTarget.value = title;
                                            e.currentTarget.blur();
                                        }
                                    }}
                                    aria-label="Print name"
                                    className="w-full text-2xl font-bold leading-tight bg-transparent border-b-2 border-primary outline-none"
                                />
                            ) : (
                                <h2 className="text-2xl font-bold leading-tight">
                                    {title}
                                    <button
                                        type="button"
                                        onClick={() => setRenaming(true)}
                                        className="ml-1.5 p-1.5 align-middle text-subtle hover:text-primary hover:bg-fill rounded-lg"
                                        title="Rename"
                                        aria-label="Rename"
                                    >
                                        <Pencil size={15} />
                                    </button>
                                </h2>
                            )}
                            {renameError && <p className="text-xs font-medium text-destructive mt-1">{renameError}</p>}
                            <p className="text-muted-foreground mt-1 text-sm">
                                {new Date(job.started_at).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                            </p>
                        </div>

                        {/* Summary */}
                        <div className="grid grid-cols-3 gap-3">
                            <StatTile icon={Clock} label="Duration">{formatDuration(job.duration_seconds)}</StatTile>
                            <StatTile icon={Scale} label="Material">{job.material_used_g || 0}g</StatTile>
                            <StatTile icon={Coins} label="Cost">€{(job.cost?.total_cost ?? 0).toFixed(2)}</StatTile>
                        </div>

                        {/* Filament */}
                        <Section
                            title="Filament"
                            action={
                                <button
                                    type="button"
                                    disabled={updating || !job.printer}
                                    onClick={handleAutoDetectSpool}
                                    className="text-[13px] font-medium text-primary hover:bg-primary/10 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1 px-2 py-0.5 rounded-md"
                                    title="Scan printer G-code for filament properties"
                                >
                                    <Sparkles size={13} />
                                    Scan
                                </button>
                            }
                        >
                            {localSpools.map((item) => (
                                <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                                    {item.spool !== null ? (
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div
                                                className="w-4 h-4 rounded-full flex-shrink-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.1)]"
                                                style={{ backgroundColor: item.spool_color_hex || undefined }}
                                            />
                                            <span className="font-medium text-foreground truncate">
                                                {item.spool_name} {item.spool_material} <span className="text-muted-foreground font-normal">({item.spool_brand})</span>
                                            </span>
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                            <div
                                                className="w-4 h-4 rounded-full flex-shrink-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.1)]"
                                                style={{ backgroundColor: item.slicer_color || UNKNOWN_COLOR }}
                                                title="Colour in the G-code"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <span className="block text-xs font-medium text-warning truncate">
                                                    <span className="font-mono">{filamentName(item.slicer_material, item.slicer_color) || 'Filament'}</span>, no spool assigned
                                                </span>
                                                <select
                                                    disabled={updating}
                                                    value=""
                                                    onChange={(e) => e.target.value && handleAssignSpoolLocal(item.id, Number(e.target.value))}
                                                    className="mt-1 w-full field py-1 text-xs"
                                                >
                                                    <option value="">Assign a spool…</option>
                                                    {spools.map(s => (
                                                        <option key={s.id} value={s.id}>
                                                            {s.color_name} {s.material} ({s.brand})
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    )}
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                        <div className="flex items-center gap-1 bg-card px-2 py-1 rounded-md shadow-card">
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.1"
                                                disabled={updating}
                                                value={item.material_used_g}
                                                onChange={(e) => {
                                                    const val = Math.max(0, Number(e.target.value));
                                                    handleUpdateWeightLocal(item.id, val);
                                                }}
                                                onKeyDown={(e) => (e.key === '-' || e.key === 'e') && e.preventDefault()}
                                                className="w-14 bg-transparent text-right font-medium text-foreground tabular-nums focus:outline-none text-xs"
                                                title="Grams used"
                                                aria-label="Grams used"
                                            />
                                            <span className="text-xs text-muted-foreground">g</span>
                                        </div>
                                        <button
                                            type="button"
                                            disabled={updating}
                                            onClick={() => handleRemoveSpoolLocal(item.id)}
                                            className="p-1 text-subtle hover:text-destructive rounded-full hover:bg-destructive/10 disabled:opacity-50"
                                            title="Remove spool"
                                            aria-label="Remove spool"
                                        >
                                            <X size={15} />
                                        </button>
                                    </div>
                                </div>
                            ))}

                            {/* Add a spool */}
                            <div className="flex items-center gap-2 px-4 py-2.5">
                                <select
                                    disabled={updating || availableSpools.length === 0}
                                    value=""
                                    onChange={(e) => e.target.value && handleAddSpoolLocal(Number(e.target.value))}
                                    className="w-full bg-transparent text-sm font-medium text-primary outline-none cursor-pointer disabled:text-subtle disabled:cursor-not-allowed"
                                >
                                    <option value="">
                                        {localSpools.length === 0
                                            ? 'Assign a Spool…'
                                            : availableSpools.length === 0 ? 'All available spools assigned' : 'Add Another Spool…'}
                                    </option>
                                    {availableSpools.map(s => (
                                        <option key={s.id} value={s.id}>
                                            {s.color_name} {s.material} ({s.brand})
                                        </option>
                                    ))}
                                </select>
                                {hasUnsavedChanges && (
                                    <button
                                        type="button"
                                        disabled={updating}
                                        onClick={handleSaveAllChanges}
                                        className="px-3.5 h-7 bg-primary hover:bg-primary/90 text-primary-foreground text-[13px] font-semibold rounded-full disabled:opacity-50 flex-shrink-0"
                                        title="Save all spool changes"
                                    >
                                        Save
                                    </button>
                                )}
                            </div>
                        </Section>
                        {statusMsg && (
                            <p className={`-mt-4 px-4 text-xs font-medium ${statusMsg.type === 'success' ? 'text-success' : 'text-destructive'}`}>
                                {statusMsg.text}
                            </p>
                        )}

                        {/* Details */}
                        <Section title="Details">
                            <Row icon={PrinterIcon} label="Printer">{printerName}</Row>
                            <Row icon={FileText} label="Source File">
                                <span className="font-mono text-xs" title={job.filename || undefined}>{job.filename || 'Unknown'}</span>
                            </Row>
                            {job.cost && (
                                <>
                                    <Row icon={Coins} label="Filament Cost">€{job.cost.filament_cost.toFixed(2)}</Row>
                                    <Row icon={Coins} label="Electricity Cost">€{job.cost.electricity_cost.toFixed(2)}</Row>
                                </>
                            )}
                        </Section>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
};

// A titled group of rows, separated by hairlines, as in an inset grouped list
const Section = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => (
    <section>
        <div className="flex items-center justify-between px-4 mb-1.5">
            <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
            {action}
        </div>
        <div className="bg-fill rounded-xl divide-y divide-border">{children}</div>
    </section>
);

// A label on the left and its value on the right
const Row = ({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) => (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground shrink-0">
            <Icon size={15} className="text-subtle" />
            {label}
        </span>
        <span className="font-medium text-foreground truncate tabular-nums">{children}</span>
    </div>
);

export default CreationDetailsModal;
