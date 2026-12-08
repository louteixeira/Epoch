import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpToLine, Calculator, Check, CheckCircle2, Clock, ExternalLink, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Estimate, PlannedPrint, Printer, Spool, UploadRules } from '../api/endpoints';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import EstimateDetails from '../components/EstimateDetails';
import { CloseButton } from '../components/SheetHeader';
import PageHeader from '../components/PageHeader';
import SegmentedControl from '../components/SegmentedControl';
import ConfirmationModal from '../components/ConfirmationModal';
import EstimateSourceBadge from '../components/EstimateSourceBadge';
import SliceButton from '../modules/slicing/SliceButton';
import { errorMessage, formatDuration, trimGcode, uploadProblem } from '@/lib/estimates';
import { openExternal } from '@/lib/shell';
import { cn, timeAgo } from '@/lib/utils';
import Money from '@/components/Money';

type View = 'queued' | 'printed';

// 'makerworld.com' for a link, or null when it can't be read as one
const siteName = (url: string) => {
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return null;
    }
};

// A card's title; clicking it renames, Return saves, Escape cancels
const CardTitle: React.FC<{ name: string; onRename: (name: string) => void }> = ({ name, onRename }) => {
    const [editing, setEditing] = useState(false);
    const save = (value: string) => {
        setEditing(false);
        const newName = value.trim();
        if (newName && newName !== name) onRename(newName);
    };
    return editing ? (
        <input
            autoFocus
            defaultValue={name}
            onBlur={(e) => save(e.currentTarget.value)}
            onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                    e.currentTarget.value = name;
                    e.currentTarget.blur();
                }
            }}
            aria-label="Name"
            className="w-full font-semibold text-foreground bg-transparent border-b-2 border-primary outline-none"
        />
    ) : (
        <h3 className="font-semibold text-foreground truncate cursor-text hover:text-primary" title="Click to rename" onClick={() => setEditing(true)}>
            {name}
        </h3>
    );
};

const IconButton: React.FC<{ title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }> = ({ title, onClick, danger, children }) => (
    <button
        onClick={onClick}
        title={title}
        aria-label={title}
        className={cn('p-1.5 rounded-full text-subtle', danger ? 'hover:text-destructive hover:bg-destructive/10' : 'hover:text-primary hover:bg-primary/10')}
    >
        {children}
    </button>
);

// Whether the spools on hand cover it: what turns "some day" into "now"
const SpoolFit: React.FC<{ planned: PlannedPrint }> = ({ planned }) => {
    const estimate = planned.estimate;
    if (!estimate) {
        return <p className="text-xs text-subtle">Drop a 3MF or G-code here to see what it takes.</p>;
    }
    const { shortages } = estimate.total;
    const unmatched = estimate.slots.filter(s => s.spool === null).length;
    if (shortages.length) {
        return (
            <p className="flex items-center gap-1 text-xs font-medium text-warning truncate">
                <AlertTriangle size={13} className="shrink-0" />
                <span className="truncate">Short on {shortages.map(s => s.spool_name).join(', ')}</span>
            </p>
        );
    }
    if (unmatched) {
        return (
            <p className="text-xs font-medium text-warning truncate">
                {unmatched === estimate.slots.length ? 'No matching spools' : `${unmatched} of ${estimate.slots.length} colours have no matching spool`}
            </p>
        );
    }
    return (
        <p className="flex items-center gap-1 text-xs font-medium text-success">
            <CheckCircle2 size={13} /> Fits your spools
        </p>
    );
};

interface CardProps {
    planned: PlannedPrint;
    rank?: number;
    busy: boolean;
    uploadRules: UploadRules | null;
    onChange: (planned: PlannedPrint) => void;
    onAction: (action: Parameters<typeof api.plannedPrintAction>[1], job?: number) => void;
    onDelete: () => void;
    onOpen: () => void;
    onError: (message: string) => void;
}

const PlannedCard: React.FC<CardProps> = ({ planned, rank, busy, uploadRules, onChange, onAction, onDelete, onOpen, onError }) => {
    const [dragging, setDragging] = useState(false);
    const [uploading, setUploading] = useState(false);
    const estimate = planned.estimate;
    const total = estimate?.total;
    const suggestion = planned.printed_suggestion;
    const printed = planned.printed_at !== null;

    const dropFile = async (file: File) => {
        const upload = trimGcode(file, uploadRules);
        const problem = uploadProblem(upload, uploadRules);
        if (problem) return onError(problem);
        setUploading(true);
        try {
            onChange(await api.estimatePlannedPrint(planned.id, upload, file.name));
        } catch (err) {
            onError(errorMessage(err, "Couldn't read that file."));
        } finally {
            setUploading(false);
        }
    };

    return (
        <Card
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files[0];
                if (file && !uploading) dropFile(file);
            }}
            data-planned-card
            className={cn('group relative py-0 gap-0 hover:shadow-raised transition-shadow duration-200', dragging && 'ring-2 ring-primary', printed && 'opacity-80')}
        >
            <div className="aspect-[4/3] relative overflow-hidden bg-fill">
                <button
                    onClick={onOpen}
                    disabled={!estimate}
                    aria-label={estimate ? `See what ${planned.name} takes` : undefined}
                    className="absolute inset-0 flex items-center justify-center text-3xl text-subtle font-semibold enabled:cursor-pointer"
                >
                    {planned.image ? <img src={planned.image} alt="" className="w-full h-full object-cover" /> : planned.name[0]}
                </button>
                {rank !== undefined && (
                    <div className="absolute top-2.5 left-2.5 material min-w-6 h-6 px-1.5 rounded-full flex items-center justify-center text-xs font-semibold text-foreground tabular-nums">
                        {rank}
                    </div>
                )}
                {total?.print_time_seconds ? (
                    <div className="absolute top-2.5 right-2.5 material px-2 py-0.5 rounded-full text-xs font-medium text-foreground tabular-nums flex items-center gap-1">
                        <Clock size={12} />
                        {estimate && ['METADATA', 'SLICED'].includes(estimate.source) ? '' : '≈ '}{formatDuration(total.print_time_seconds)}
                    </div>
                ) : null}
                {estimate && (
                    <div className="absolute bottom-2.5 left-2.5 material rounded-full">
                        <EstimateSourceBadge source={estimate.source} />
                    </div>
                )}
                {(dragging || uploading) && (
                    <div className="absolute inset-0 material flex flex-col items-center justify-center gap-2 text-sm font-medium text-primary">
                        {uploading ? <Loader2 className="animate-spin" size={22} /> : null}
                        {uploading ? 'Working out the estimate…' : 'Drop to estimate from this file'}
                    </div>
                )}
                <div className="absolute bottom-2.5 right-2.5 flex items-center gap-0.5 material rounded-full px-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    {planned.url && (
                        <IconButton title="Open the model's page" onClick={() => openExternal(planned.url)}>
                            <ExternalLink size={14} />
                        </IconButton>
                    )}
                    {!printed && rank !== 1 && (
                        <IconButton title="Move to the top" onClick={() => onAction('move_to_top')}>
                            <ArrowUpToLine size={14} />
                        </IconButton>
                    )}
                    <IconButton title="Remove" onClick={onDelete} danger>
                        <Trash2 size={14} />
                    </IconButton>
                </div>
            </div>

            <div className="px-4 py-3.5 space-y-2">
                <div className="min-w-0">
                    <CardTitle
                        name={planned.name}
                        onRename={async (name) => {
                            try {
                                onChange(await api.renamePlannedPrint(planned.id, name));
                            } catch (err) {
                                onError(errorMessage(err, "Couldn't rename it. Try again."));
                            }
                        }}
                    />
                    <p className="text-[13px] text-muted-foreground truncate">
                        {planned.designer ? `by ${planned.designer}` : siteName(planned.url) ?? estimate?.original_name ?? 'Added by hand'}
                    </p>
                </div>

                {total && estimate && (
                    <div className="flex items-center justify-between gap-2 text-[13px] tabular-nums">
                        <span className="text-muted-foreground">
                            {total.grams}g{estimate.plates.length > 1 ? ` · ${estimate.plates.length} plates` : ''}
                        </span>
                        <span className="font-semibold text-foreground"><Money amount={total.cost.total_cost} /></span>
                    </div>
                )}
                {!printed && <SpoolFit planned={planned} />}

                {suggestion && (
                    <div className="p-2.5 rounded-xl bg-primary/10 space-y-2">
                        <p className="text-xs text-foreground">
                            Printed as <span className="font-semibold">{suggestion.name}</span> {timeAgo(suggestion.started_at)}?
                        </p>
                        <div className="flex gap-1.5">
                            <Button size="xs" disabled={busy} onClick={() => onAction('mark_printed', suggestion.job)}>Yes, it's printed</Button>
                            <Button size="xs" variant="ghost" disabled={busy} onClick={() => onAction('dismiss_printed_suggestion', suggestion.job)}>Not this one</Button>
                        </div>
                    </div>
                )}

                {printed ? (
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="flex items-center gap-1 min-w-0 text-success font-medium">
                            <CheckCircle2 size={14} className="shrink-0" />
                            <span className="truncate">
                                Printed {new Date(planned.printed_at!).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                            </span>
                        </span>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction('requeue')}>
                            <RotateCcw /> Print again
                        </Button>
                    </div>
                ) : !suggestion && (
                    <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => onAction('mark_printed')}>
                        <Check /> Printed
                    </Button>
                )}
            </div>
        </Card>
    );
};

// Models saved to print later, each with what it takes, so picking one and starting is easy
// What a sheet shows: a card's estimate, or a file just checked that isn't on the list
type Opened = { estimate: Estimate; planned: PlannedPrint | null };

const EstimateSheet: React.FC<{
    opened: Opened | null;
    printers: Printer[];
    spools: Spool[];
    adding: boolean;
    onChange: (estimate: Estimate) => void;
    onSliced: (estimate: Estimate) => void;
    onAdd: () => void;
    onClose: () => void;
}> = ({ opened, printers, spools, adding, onChange, onSliced, onAdd, onClose }) => (
    <Dialog open={opened !== null} onOpenChange={(open: boolean) => !open && onClose()}>
        <DialogContent showCloseButton={false} className="max-w-2xl sm:max-w-2xl p-0 gap-0 overflow-hidden max-h-[calc(100dvh-2rem)] flex flex-col">
            {opened && (
                <>
                    <div className="flex items-start gap-3 px-6 pt-5 pb-3">
                        <div className="min-w-0 flex-1">
                            <DialogTitle className="text-xl font-semibold truncate">
                                {opened.planned?.name ?? opened.estimate.original_name}
                            </DialogTitle>
                            {opened.planned && opened.planned.estimate?.original_name !== opened.planned.name && (
                                <p className="text-[13px] text-muted-foreground truncate">{opened.estimate.original_name}</p>
                            )}
                        </div>
                        <EstimateSourceBadge source={opened.estimate.source} />
                        <CloseButton onClick={onClose} />
                    </div>
                    <div className="px-6 pb-6 overflow-y-auto space-y-6">
                        <EstimateDetails estimate={opened.estimate} printers={printers} spools={spools} onChange={onChange} />
                        <SliceButton estimate={opened.estimate} onSliced={onSliced} />
                    </div>
                    {!opened.planned && (
                        <div className="px-6 py-4 border-t border-border flex items-center justify-between gap-3">
                            <p className="text-[13px] text-muted-foreground">Not on your list. Cost checks are cleared after a week.</p>
                            <Button onClick={onAdd} disabled={adding}>
                                {adding ? <Loader2 className="animate-spin" /> : <Plus />} Add to To Print
                            </Button>
                        </div>
                    )}
                </>
            )}
        </DialogContent>
    </Dialog>
);

// Models saved to print later, each with what it takes, so picking one and starting is
// easy. A file dropped on the page is checked first and added only when asked.
// openId: an estimate to show straight away, as when the widget links here
const ToPrint: React.FC<{ openId?: number | null }> = ({ openId }) => {
    const [view, setView] = useState<View>('queued');
    const [items, setItems] = useState<PlannedPrint[]>([]);
    const [loading, setLoading] = useState(true);
    const [text, setText] = useState('');
    const [adding, setAdding] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [uploadRules, setUploadRules] = useState<UploadRules | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<PlannedPrint | null>(null);
    const [printers, setPrinters] = useState<Printer[]>([]);
    const [spools, setSpools] = useState<Spool[]>([]);
    const [opened, setOpened] = useState<Opened | null>(null);
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [dragging, setDragging] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const load = async (which: View) => {
        try {
            setItems(await api.getPlannedPrints(which === 'printed'));
        } catch {
            setError("Couldn't load your list.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load(view);
    }, [view]);

    useEffect(() => {
        // Uploads still work without the rules; the server checks every file anyway
        api.getUploadRules().then(setUploadRules).catch(console.error);
        api.getPrinters().then(setPrinters).catch(console.error);
        api.getSpools().then(setSpools).catch(console.error);
    }, []);

    useEffect(() => {
        if (!openId) return;
        // The card it's on, if it was added to the list since
        Promise.all([api.getEstimate(openId), api.getPlannedPrints(), api.getPlannedPrints(true)])
            .then(([estimate, queued, printed]) => setOpened({
                estimate,
                planned: [...queued, ...printed].find(p => p.estimate?.id === estimate.id) ?? null,
            }))
            .catch(() => setError('That estimate has been cleared. Check the file again.'));
    }, [openId]);

    const add = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!text.trim() || adding) return;
        setAdding(true);
        setError('');
        setNotice('');
        try {
            const planned = await api.createPlannedPrint(text.trim());
            setText('');
            if (planned.warning) setNotice(planned.warning);
            if (view === 'queued') setItems(prev => [...prev, planned]);
            else setView('queued');
        } catch (err) {
            setError(errorMessage(err, "Couldn't add it. Try again."));
        } finally {
            setAdding(false);
        }
    };

    // A file's cost, shown before it's on the list
    const checkFile = async (file: File) => {
        setError('');
        setNotice('');
        const upload = trimGcode(file, uploadRules);
        const problem = uploadProblem(upload, uploadRules);
        if (problem) return setError(problem);
        setUploadProgress(0);
        try {
            // The printers may not have loaded yet when a file is dropped straight away
            const printer = printers[0] ?? (await api.getPrinters())[0];
            const estimate = await api.createEstimate(upload, file.name, printer?.id ?? null, setUploadProgress);
            setOpened({ estimate, planned: null });
        } catch (err) {
            setError(errorMessage(err, 'Upload failed. Check the file and try again.'));
        } finally {
            setUploadProgress(null);
        }
    };

    const addChecked = async () => {
        if (!opened) return;
        setAdding(true);
        try {
            const planned = await api.planEstimate(opened.estimate.id);
            setOpened(null);
            if (view === 'queued') setItems(prev => [...prev, planned]);
            else setView('queued');
        } catch (err) {
            setError(errorMessage(err, "Couldn't add it. Try again."));
            setOpened(null);
        } finally {
            setAdding(false);
        }
    };

    // The printer or a spool changed in the sheet: the card's numbers follow
    const estimateChanged = (estimate: Estimate) => {
        setOpened(prev => (prev ? { ...prev, estimate } : prev));
        setItems(prev => prev.map(p => (p.estimate?.id === estimate.id ? { ...p, estimate } : p)));
    };

    // Slicing replaced the opened estimate with a new one: the sheet and its card show that
    const estimateSliced = (sliced: Estimate) => {
        const replaced = opened?.estimate.id;
        setOpened(prev => (prev ? { ...prev, estimate: sliced } : prev));
        setItems(prev => prev.map(p => (p.estimate && p.estimate.id === replaced ? { ...p, estimate: sliced } : p)));
    };

    const act = async (planned: PlannedPrint, action: Parameters<typeof api.plannedPrintAction>[1], job?: number) => {
        setBusy(true);
        setError('');
        try {
            await api.plannedPrintAction(planned.id, action, job);
            await load(view);
        } catch (err) {
            setError(errorMessage(err, "Couldn't save that. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!deleteTarget) return;
        try {
            await api.deletePlannedPrint(deleteTarget.id);
            setItems(prev => prev.filter(p => p.id !== deleteTarget.id));
        } catch (err) {
            setError(errorMessage(err, "Couldn't remove it."));
        }
        setDeleteTarget(null);
    };

    const uploading = uploadProgress !== null;

    return (
        <div
            className="space-y-8"
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
            onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                // A card takes a file dropped on it; an open sheet isn't a place to drop one
                if ((e.target as Element).closest('[data-planned-card], [role="dialog"]')) return;
                const file = e.dataTransfer.files[0];
                if (file && !uploading) checkFile(file);
            }}
        >
            <PageHeader title="To Print" subtitle="Models you mean to print, with what each one takes." />

            <div className={cn('sticky top-0 z-20 material -mx-3 px-3 py-2 rounded-xl flex flex-wrap items-center gap-2', dragging && 'ring-2 ring-primary')}>
                <SegmentedControl
                    segments={[{ value: 'queued', label: 'Up Next' }, { value: 'printed', label: 'Printed' }]}
                    value={view}
                    onChange={(value) => { setLoading(true); setView(value); }}
                />
                <form onSubmit={add} className="flex-1 min-w-64 flex items-center gap-2">
                    <input
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="Paste a MakerWorld link, or type a name"
                        aria-label="MakerWorld link or name"
                        className="flex-1 min-w-0 h-9 px-3 bg-fill rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:bg-card focus:ring-3 focus:ring-ring/25"
                    />
                    <Button type="submit" disabled={adding || !text.trim()}>
                        {adding ? <Loader2 className="animate-spin" /> : <Plus />}
                        <span className="hidden sm:inline">Add</span>
                    </Button>
                </form>
                <input
                    ref={fileInput}
                    type="file"
                    accept={uploadRules?.extensions.join(',')}
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) checkFile(file);
                    }}
                />
                <Button
                    variant="outline"
                    disabled={uploading}
                    onClick={() => fileInput.current?.click()}
                    title="See what a 3MF, STL or G-code takes; drop one anywhere on the page too"
                >
                    {uploading ? <Loader2 className="animate-spin" /> : <Calculator />}
                    <span className="hidden sm:inline">
                        {uploading ? (uploadProgress < 100 ? `Uploading… ${uploadProgress}%` : 'Working it out…') : 'Check a File'}
                    </span>
                </Button>
            </div>

            {(error || notice) && (
                <div className={cn('flex items-start gap-2 p-4 rounded-xl text-sm', error ? 'bg-destructive/10 text-destructive' : 'bg-warning/10 text-warning')}>
                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    <span>{error || notice}</span>
                </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {loading ? (
                    <div className="col-span-full p-12 text-center text-muted-foreground">Loading…</div>
                ) : items.length ? items.map((planned, index) => (
                    <PlannedCard
                        key={planned.id}
                        planned={planned}
                        rank={view === 'queued' ? index + 1 : undefined}
                        busy={busy}
                        uploadRules={uploadRules}
                        onChange={(changed) => setItems(prev => prev.map(p => (p.id === changed.id ? changed : p)))}
                        onAction={(action, job) => act(planned, action, job)}
                        onDelete={() => setDeleteTarget(planned)}
                        onOpen={() => planned.estimate && setOpened({ estimate: planned.estimate, planned })}
                        onError={setError}
                    />
                )) : (
                    <div className="col-span-full py-16 px-6 text-center bg-card rounded-2xl shadow-card">
                        <div className="max-w-md mx-auto">
                            {view === 'queued' ? (
                                <>
                                    <h3 className="text-lg font-semibold text-foreground">Nothing lined up</h3>
                                    <p className="text-muted-foreground mt-1">
                                        Paste a MakerWorld link above, or drop a 3MF, STL or G-code here. Epoch works out its
                                        filament, time and cost, and tells you whether your spools cover it.
                                    </p>
                                </>
                            ) : (
                                <h3 className="text-lg font-semibold text-foreground">Nothing printed from your list yet</h3>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <EstimateSheet
                opened={opened}
                printers={printers}
                spools={spools}
                adding={adding}
                onChange={estimateChanged}
                onSliced={estimateSliced}
                onAdd={addChecked}
                onClose={() => setOpened(null)}
            />

            <ConfirmationModal
                isOpen={deleteTarget !== null}
                onClose={() => setDeleteTarget(null)}
                onConfirm={remove}
                title="Remove from To Print"
                message={`Remove “${deleteTarget?.name ?? ''}” from your list?`}
                confirmLabel="Remove"
            />
        </div>
    );
};

export default ToPrint;
