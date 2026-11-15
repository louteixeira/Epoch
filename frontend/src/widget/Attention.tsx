import React, { useState } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { api } from '../api/endpoints';
import type { PrintJob, PrintJobSpoolItem, PrinterSlot, Spool } from '../api/endpoints';
import RemainingBar from '../components/RemainingBar';
import SwapSpoolModal from '../components/SwapSpoolModal';
import type { SwapTarget } from '../components/SwapSpoolModal';
import { appLink, NEEDS_SPOOL_VIEW } from '@/lib/links';
import { openInApp } from '@/lib/shell';
import { isRunningLow, slotMismatch, spoolLabel } from '@/lib/spools';
import { cn, filamentName, UNKNOWN_COLOR } from '@/lib/utils';
import VerdictRow from './VerdictRow';

export interface PrinterFilament {
    printerId: number;
    printerName: string;
    connected: boolean;
    slots: PrinterSlot[];
}

interface Props {
    needingSpool: PrintJob[];
    needingSpoolCount: number;
    spools: Spool[];
    filament: PrinterFilament[];
    // Recent prints the printer called done that the user hasn't judged
    needingVerdict: PrintJob[];
    // After a fix: reload what the widget shows
    onChanged: () => void;
}

const Swatch: React.FC<{ color: string | null; empty?: boolean; size?: string }> = ({ color, empty, size = 'w-3 h-3' }) => (
    <span
        className={cn('shrink-0 rounded-full', size, empty ? 'border border-dashed border-subtle' : 'ring-1 ring-inset ring-black/10 dark:ring-white/25')}
        style={empty ? undefined : { backgroundColor: color ?? UNKNOWN_COLOR }}
    />
);

const ActionButton: React.FC<{ onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }> = ({ onClick, disabled, className = 'max-w-[60%] truncate', children }) => (
    <button
        onClick={onClick}
        disabled={disabled}
        className={cn(className, "shrink-0 text-xs font-medium text-primary bg-primary/10 hover:bg-primary/15 px-2.5 py-1 rounded-full disabled:opacity-50")}
    >
        {children}
    </button>
);

const Row: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="flex gap-3 px-3 py-2.5">{children}</div>;

// What in Epoch is waiting on you: prints whose filament has no spool, spools running out,
// and filament slots whose link doesn't match what's loaded. Each can be fixed from here
// in one click where Epoch knows the answer.
const Attention: React.FC<Props> = ({ needingSpool, needingSpoolCount, spools, filament, needingVerdict, onChanged }) => {
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [swapping, setSwapping] = useState<SwapTarget | null>(null);
    const spool = (id: number | null) => spools.find(s => s.id === id);

    const run = async (key: string, fix: () => Promise<unknown>) => {
        setBusy(key);
        setError('');
        try {
            await fix();
            onChanged();
        } catch (err) {
            console.error(err);
            setError("Couldn't save that. Try again in Epoch.");
        } finally {
            setBusy(null);
        }
    };

    // The print's whole filament list goes back, with this one item now on its spool
    const assign = (job: PrintJob, item: PrintJobSpoolItem, spoolId: number) => run(`job-${item.id}`, () =>
        api.savePrintJobSpools(job.id, (job.spools ?? []).map(i => ({
            item_id: i.id,
            spool_id: i.id === item.id ? spoolId : i.spool,
            material_used_g: i.material_used_g,
        }))));

    // A spool already asked about as probably swapped isn't listed again as running low
    const askedToSwap = new Set(filament.flatMap(f => f.slots.filter(s => s.probably_ran_out).map(s => s.spool)));
    const lowSpools = spools.filter(s => isRunningLow(s) && !askedToSwap.has(s.id));
    type SlotIssue = { printerId: number; printerName: string; slot: PrinterSlot; linked?: Spool; problem: string; fix: Spool | null; swap?: boolean };
    const slotIssues = filament.flatMap(({ printerId, printerName, connected, slots }) => slots.flatMap((slot): SlotIssue[] => {
        const linked = spool(slot.spool);
        const mismatch = slotMismatch(slot, linked, connected);
        if (mismatch) return [{ printerId, printerName, slot, linked, problem: mismatch, fix: null }];
        // Going by weight alone, which drifts: only the user knows whether it was replaced
        if (linked && slot.probably_ran_out) {
            return [{ printerId, printerName, slot, linked, problem: 'About used up. Replaced it?', fix: null, swap: true }];
        }
        // Loaded, but Epoch doesn't know from which spool
        if (connected && slot.material && !slot.spool) {
            return [{ printerId, printerName, slot, linked, problem: 'No spool linked', fix: spool(slot.suggested_spool) ?? null }];
        }
        return [];
    }));
    const showPrinterName = filament.length > 1;
    const more = needingSpoolCount - needingSpool.length;

    if (!needingVerdict.length && !needingSpoolCount && !lowSpools.length && !slotIssues.length) {
        return (
            <div className="flex items-center gap-2.5 px-3 py-3 bg-card rounded-xl shadow-card text-sm text-muted-foreground">
                <CheckCircle2 size={18} className="text-success shrink-0" />
                Nothing needs you right now.
            </div>
        );
    }

    return (
        <div className="space-y-1.5">
            <div className="bg-card rounded-xl shadow-card divide-y divide-border">
                {needingVerdict.map(job => <VerdictRow key={`verdict-${job.id}`} job={job} onChanged={onChanged} />)}
                {needingSpool.map(job => (
                    <Row key={job.id}>
                        <button
                            onClick={() => openInApp(appLink('creations', NEEDS_SPOOL_VIEW))}
                            className="w-10 h-10 shrink-0 rounded-lg bg-fill overflow-hidden flex items-center justify-center text-sm font-semibold text-subtle"
                            aria-label={`Open ${job.print_name} in Epoch`}
                        >
                            {job.thumbnail ? <img src={job.thumbnail} alt="" className="w-full h-full object-contain p-0.5" /> : job.print_name[0]}
                        </button>
                        <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm font-medium text-foreground truncate">{job.print_name}</p>
                            {(job.spools ?? []).filter(item => item.spool === null).map(item => {
                                const suggestion = spool(item.suggested_spool);
                                return (
                                    <div key={item.id} className="flex items-center justify-between gap-2">
                                        <span className="flex items-center gap-1.5 min-w-0 text-xs text-muted-foreground">
                                            <Swatch color={item.slicer_color || null} />
                                            <span className="truncate" title={filamentName(item.slicer_material, item.slicer_color)}>
                                                {item.slicer_material || 'Filament'} · {Math.round(item.material_used_g)}g
                                            </span>
                                        </span>
                                        {suggestion ? (
                                            <ActionButton onClick={() => assign(job, item, suggestion.id)} disabled={busy !== null}>
                                                Use {spoolLabel(suggestion)}
                                            </ActionButton>
                                        ) : (
                                            <span className="shrink-0 text-xs text-subtle">No matching spool</span>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </Row>
                ))}
                {more > 0 && (
                    <button
                        onClick={() => openInApp(appLink('creations', NEEDS_SPOOL_VIEW))}
                        className="w-full flex items-center justify-between px-3 py-2.5 text-sm text-primary hover:bg-fill"
                    >
                        {more} more {more === 1 ? 'job needs' : 'jobs need'} a spool
                        <ChevronRight size={16} />
                    </button>
                )}

                {slotIssues.map(({ printerId, printerName, slot, linked, problem, fix, swap }) => (
                    <Row key={`${printerId}-${slot.code}`}>
                        <Swatch color={linked?.color_hex ?? slot.color} empty={!linked && !slot.material} size="w-7 h-7" />
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-foreground truncate">
                                <span className="font-mono text-xs text-subtle mr-1.5">{slot.code}</span>
                                {linked ? spoolLabel(linked) : `${slot.material} loaded`}
                            </p>
                            <p className="text-xs text-warning truncate">{showPrinterName ? `${printerName}: ` : ''}{problem}</p>
                        </div>
                        <div className="self-center">
                            {swap && linked ? (
                                // A short label, so it keeps its width where a spool name may be cut short
                                <ActionButton
                                    className="whitespace-nowrap"
                                    onClick={() => setSwapping({ printerId, code: slot.code, old: linked, suggested: slot.suggested_spool })}
                                    disabled={busy !== null}
                                >
                                    Swapped…
                                </ActionButton>
                            ) : fix ? (
                                <ActionButton
                                    onClick={() => run(`slot-${printerId}-${slot.code}`, () => api.setPrinterSlot(printerId, slot.code, fix.id))}
                                    disabled={busy !== null}
                                >
                                    Link {spoolLabel(fix)}
                                </ActionButton>
                            ) : (
                                <ActionButton onClick={() => openInApp(appLink('settings'))}>Fix in Settings</ActionButton>
                            )}
                        </div>
                    </Row>
                ))}

                {lowSpools.map(s => (
                    <Row key={`spool-${s.id}`}>
                        <Swatch color={s.color_hex} size="w-7 h-7" />
                        <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                                <p className="text-sm font-medium text-foreground truncate">{spoolLabel(s)}</p>
                                <span className="shrink-0 text-xs font-medium text-foreground tabular-nums">{Math.round(s.weight_remaining_g)}g left</span>
                            </div>
                            <RemainingBar remaining={s.weight_remaining_g} initial={s.weight_initial_g} className="h-1 mt-1.5" />
                        </div>
                    </Row>
                ))}
            </div>
            {error && <p className="px-1 text-xs font-medium text-destructive">{error}</p>}
            <SwapSpoolModal target={swapping} spools={spools} onClose={() => setSwapping(null)} onSwapped={onChanged} />
        </div>
    );
};

export default Attention;
