import React, { useEffect, useRef, useState } from 'react';
import { X, Clock, Scale, Printer as PrinterIcon, FileText, Sparkles, Layers } from 'lucide-react';
import { api } from '../api/endpoints';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Print, PrintJob, Spool, PrintJobSpoolItem } from '../api/endpoints';
import { UNKNOWN_COLOR, filamentName } from '@/lib/utils';
import { jobStatus, jobTitle } from '@/lib/jobStatus';
import { BackButton, CloseButton } from './SheetHeader';
import StatTile from './StatTile';
import CostSummary from './CostSummary';
import EditableTitle from './EditableTitle';
import { Row, Section } from './InsetList';
import SwapSpoolModal from './SwapSpoolModal';
import type { SwapTarget } from './SwapSpoolModal';
import VerdictButtons from './VerdictButtons';

// The size of a job's or a print's sheet
export const SHEET_CLASS = "max-w-4xl sm:max-w-4xl p-0 gap-0 overflow-hidden max-h-[calc(100dvh-2rem)]";

// The "Add to a print" choice that starts a new print from this job alone
const NEW_PRINT = 'new';

interface JobDetailsProps {
    job: PrintJob;
    onClose: () => void;
    onUpdate?: (updatedJob: PrintJob) => void;
    // When the job was opened from another sheet: going back to it
    back?: { label: string; onBack: () => void };
}

const formatDuration = (seconds: number | null) => {
    if (!seconds) return '0h 0m';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
};

// A job's sheet, as its own dialog or in place of the print sheet it was opened from
export const JobDetails: React.FC<JobDetailsProps> = ({ job, onClose, onUpdate, back }) => {
    const [spools, setSpools] = useState<Spool[]>([]);
    const [updating, setUpdating] = useState(false);
    const [localSpools, setLocalSpools] = useState<PrintJobSpoolItem[]>([]);
    const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [swapping, setSwapping] = useState<SwapTarget | null>(null);

    // After a swap found from this print: its filament may now be on the new spool
    const reloadAfterSwap = async () => {
        api.getSpools().then(setSpools).catch(console.error);
        const updated = await api.getPrintJob(job.id);
        setLocalSpools(updated.spools ? [...updated.spools] : []);
        if (onUpdate) onUpdate(updated);
    };

    // The prints this job could be added to
    const [prints, setPrints] = useState<Print[]>([]);
    const [grouping, setGrouping] = useState(false);
    const [groupError, setGroupError] = useState('');

    const handleRename = async (name: string) => {
        if (!job) return;
        const updated = await api.updatePrintJob(job.id, { print_name: name });
        if (onUpdate) onUpdate(updated);
    };

    // How it came out: 👍/👎 and a note, each saved as soon as it changes
    const [note, setNote] = useState(job.notes ?? '');
    const [verdictError, setVerdictError] = useState('');
    // Clicking 👍/👎 right after typing saves the note on blur too: only the last answer is shown
    const lastVerdictSave = useRef(0);
    const saveVerdict = async (change: Partial<PrintJob>) => {
        const request = ++lastVerdictSave.current;
        setVerdictError('');
        try {
            const updated = await api.updatePrintJob(job.id, change);
            if (onUpdate && request === lastVerdictSave.current) onUpdate(updated);
        } catch (err) {
            console.error("Failed to save the verdict", err);
            setVerdictError("Couldn't save that. Try again.");
        }
    };

    // Puts the job in a print, a new one or none, then shows it as it is now
    const changePrint = async (change: (job: PrintJob) => Promise<unknown>) => {
        if (!job) return;
        setGrouping(true);
        setGroupError('');
        try {
            await change(job);
            const updated = await api.getPrintJob(job.id);
            if (onUpdate) onUpdate(updated);
            api.getPrints().then(setPrints).catch(console.error);
        } catch (err) {
            console.error("Failed to change the job's print", err);
            setGroupError("Couldn't change the print. Try again.");
        } finally {
            setGrouping(false);
        }
    };

    const handleAddToPrint = (choice: string) => changePrint(job => choice === NEW_PRINT
        ? api.createPrint([job.id])
        : api.addJobsToPrint(Number(choice), [job.id]));

    const handleRemoveFromPrint = () => changePrint(job => api.removeJobsFromPrint(job.print!, [job.id]));

    const handleAcceptSuggestion = () => changePrint(job => api.acceptPrintSuggestion(job.id));

    const handleDismissSuggestion = () => changePrint(job => api.dismissPrintSuggestion(job.id));

    // Shown afresh for each job
    const jobId = job.id;
    useEffect(() => {
        setStatusMsg(null);
        setGroupError('');
        api.getSpools().then(setSpools).catch(console.error);
        api.getPrints().then(setPrints).catch(console.error);
    }, [jobId]);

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
            slot: null,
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

    const title = jobTitle(job);
    const firstLetter = title[0]?.toUpperCase() || '?';

    const status = jobStatus(job);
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
        <>
                <DialogTitle className="sr-only">{title} Details</DialogTitle>
                {back && <BackButton label={back.label} onClick={back.onBack} className="absolute top-4 left-4 z-20" />}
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
                            <EditableTitle key={job.id} title={title} label="Job name" onRename={handleRename} />
                            <p className="text-muted-foreground mt-1 text-sm">
                                {new Date(job.started_at).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                            </p>
                        </div>

                        {/* Summary */}
                        <div className="space-y-3">
                            {job.cost && <CostSummary cost={job.cost} />}
                            <div className="grid grid-cols-2 gap-3">
                                <StatTile icon={Clock} label="Duration">{formatDuration(job.duration_seconds)}</StatTile>
                                <StatTile icon={Scale} label="Material">{job.material_used_g || 0}g</StatTile>
                            </div>
                        </div>

                        {/* How it came out; a 👎 counts a job the printer finished as failed */}
                        {job.status !== 'printing' && (
                            <Section title={job.status === 'success' ? 'How it came out' : 'Notes'}>
                                {job.status === 'success' && <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                                    <span className="text-muted-foreground">
                                        {job.rating === 5 ? 'Came out well' : job.rating === 1 ? 'Came out wrong' : job.rating ? `Rated ${job.rating} of 5` : 'Not judged yet'}
                                    </span>
                                    <VerdictButtons value={job.rating} onChange={rating => saveVerdict({ rating, notes: note })} />
                                </div>}
                                <div className="px-4 py-2.5">
                                    <textarea
                                        value={note}
                                        onChange={e => setNote(e.target.value)}
                                        onBlur={() => note !== (job.notes ?? '') && saveVerdict({ notes: note })}
                                        rows={2}
                                        placeholder="Notes: what went wrong, what to change next time"
                                        aria-label="Notes"
                                        className="w-full bg-transparent text-sm text-foreground placeholder:text-subtle outline-none resize-none"
                                    />
                                </div>
                            </Section>
                        )}
                        {verdictError && <p className="-mt-4 px-4 text-xs font-medium text-destructive">{verdictError}</p>}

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
                                            <div className="min-w-0">
                                                <span className="block font-medium text-foreground truncate">
                                                    {item.spool_name} {item.spool_material} <span className="text-muted-foreground font-normal">({item.spool_brand})</span>
                                                </span>
                                                {/* A swap noticed late: this print already ran on the next spool */}
                                                {item.slot && spools.some(s => s.id === item.spool) && (
                                                    <button
                                                        type="button"
                                                        disabled={updating}
                                                        onClick={() => setSwapping({
                                                            printerId: job.printer,
                                                            code: item.slot!,
                                                            old: spools.find(s => s.id === item.spool)!,
                                                            // Most likely another spool of the same filament
                                                            suggested: spools.find(s => s.id !== item.spool
                                                                && s.material === item.spool_material
                                                                && s.color_hex.toLowerCase() === item.spool_color_hex?.toLowerCase()
                                                                && s.weight_remaining_g > 0)?.id ?? null,
                                                            sinceJob: { id: job.id, name: jobTitle(job) },
                                                        })}
                                                        className="text-xs text-primary hover:underline disabled:opacity-50"
                                                    >
                                                        Spool swapped before this print?
                                                    </button>
                                                )}
                                            </div>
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

                        {/* The print this job is part of */}
                        <Section title="Print">
                            {job.print !== null ? (
                                <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                                    <span className="flex items-center gap-2 min-w-0">
                                        <Layers size={15} className="text-subtle shrink-0" />
                                        <span className="font-medium text-foreground truncate">{job.print_title}</span>
                                    </span>
                                    <button
                                        type="button"
                                        disabled={grouping}
                                        onClick={handleRemoveFromPrint}
                                        className="text-[13px] font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50 px-2 py-0.5 rounded-md shrink-0"
                                    >
                                        Remove from Print
                                    </button>
                                </div>
                            ) : (
                                <>
                                {/* A print it looks like part of; nothing is grouped until it's accepted */}
                                {job.print_suggestion && (
                                    <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                                        <span className="flex items-center gap-2 min-w-0">
                                            <Sparkles size={15} className="text-primary shrink-0" />
                                            <span className="min-w-0 text-muted-foreground">
                                                {job.print_suggestion.print !== null
                                                    ? 'Looks like part of '
                                                    : `Looks like it goes with ${job.print_suggestion.other_jobs} other ${job.print_suggestion.other_jobs === 1 ? 'job' : 'jobs'}: `}
                                                <span className="font-medium text-foreground">{job.print_suggestion.name}</span>
                                            </span>
                                        </span>
                                        <span className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                disabled={grouping}
                                                onClick={handleDismissSuggestion}
                                                className="text-[13px] font-medium text-muted-foreground hover:bg-fill-strong disabled:opacity-50 px-2 py-0.5 rounded-md"
                                                title="Don't suggest a print for this job again"
                                            >
                                                Dismiss
                                            </button>
                                            <button
                                                type="button"
                                                disabled={grouping}
                                                onClick={handleAcceptSuggestion}
                                                className="px-3 h-7 bg-primary hover:bg-primary/90 text-primary-foreground text-[13px] font-semibold rounded-full disabled:opacity-50"
                                            >
                                                {job.print_suggestion.print !== null ? 'Add' : 'Group'}
                                            </button>
                                        </span>
                                    </div>
                                )}
                                <div className="flex items-center gap-2 px-4 py-2.5">
                                    <Layers size={15} className="text-subtle shrink-0" />
                                    <select
                                        disabled={grouping}
                                        value=""
                                        onChange={(e) => e.target.value && handleAddToPrint(e.target.value)}
                                        aria-label="Add to a print"
                                        className="w-full bg-transparent text-sm font-medium text-primary outline-none cursor-pointer disabled:text-subtle disabled:cursor-not-allowed"
                                    >
                                        <option value="">Add to a Print…</option>
                                        <option value={NEW_PRINT}>New Print From This Job</option>
                                        {prints.map(p => (
                                            <option key={p.id} value={p.id}>
                                                {p.name} ({p.job_count} {p.job_count === 1 ? 'job' : 'jobs'})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                </>
                            )}
                        </Section>
                        {groupError && <p className="-mt-4 px-4 text-xs font-medium text-destructive">{groupError}</p>}

                        {/* Details */}
                        <Section title="Details">
                            <Row icon={PrinterIcon} label="Printer">{printerName}</Row>
                            <Row icon={FileText} label="Source File">
                                <span className="font-mono text-xs" title={job.filename || undefined}>{job.filename || 'Unknown'}</span>
                            </Row>
                        </Section>
                    </div>
                </div>
                <SwapSpoolModal target={swapping} spools={spools} onClose={() => setSwapping(null)} onSwapped={reloadAfterSwap} />
        </>
    );
};

interface CreationDetailsModalProps {
    isOpen: boolean;
    onClose: () => void;
    job: PrintJob | null;
    onUpdate?: (updatedJob: PrintJob) => void;
}

const CreationDetailsModal: React.FC<CreationDetailsModalProps> = ({ isOpen, onClose, job, onUpdate }) => (
    <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
        <DialogContent showCloseButton={false} className={SHEET_CLASS}>
            {job && <JobDetails key={job.id} job={job} onClose={onClose} onUpdate={onUpdate} />}
        </DialogContent>
    </Dialog>
);

export default CreationDetailsModal;
