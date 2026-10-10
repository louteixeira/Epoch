import React, { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, Clock, Coins, FileText, Info, Loader2, Scale, Trash2, Upload } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Estimate, EstimateNote, EstimateSlot, Printer, Spool, UploadRules } from '../api/endpoints';

// Slicers write their estimates at the start and end of G-code; the moves in
// between can be 100+ MB, so only the two ends are sent. The server says which
// ranges it reads, so nothing it needs is dropped; without its rules the whole
// file goes up.
const trimGcode = (file: File, rules: UploadRules | null): Blob => {
    if (!rules) return file;
    const { gcode_extensions, gcode_head_bytes: head, gcode_tail_bytes: tail } = rules;
    const isGcode = gcode_extensions.some(ext => file.name.toLowerCase().endsWith(ext));
    if (!isGcode || file.size <= head + tail) return file;
    return new Blob([file.slice(0, head), '\n', file.slice(file.size - tail)]);
};

const NOTE_TEXT: Record<EstimateNote, string> = {
    supports: "It uses supports, which aren't counted, so expect a little more filament and time.",
    purge: "It's multi-colour; the filament purged when switching colours isn't counted.",
    painted: "It has painted colours, which are counted under each part's main filament.",
    cutouts: "Some cut-out parts couldn't be applied, so the filament may be overestimated.",
    stl_defaults: 'STL files have no print settings, so 2 walls, 15% infill and 0.2 mm layers are assumed.',
};

const formatDuration = (seconds: number | null) => {
    if (!seconds) return '—';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};

const isNotFound = (err: unknown) => isAxiosError(err) && err.response?.status === 404;

const errorMessage = (err: unknown, fallback: string) => {
    const detail = isAxiosError(err) ? err.response?.data?.detail : undefined;
    return typeof detail === 'string' ? detail : fallback;
};

const StatTile = ({ label, icon: Icon, accent, children }: {
    label: string;
    icon: React.ElementType;
    accent: string;
    children: React.ReactNode;
}) => (
    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100/80 flex flex-col justify-between">
        <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
            <div className={`p-1.5 rounded-lg ${accent}`}>
                <Icon size={16} />
            </div>
        </div>
        <div className="text-2xl font-extrabold text-slate-800 tracking-tight mt-3 flex items-baseline">{children}</div>
    </div>
);

const SlotRow = ({ slot, grams, spools, disabled, onAssign }: {
    slot: EstimateSlot;
    grams: number;
    spools: Spool[];
    disabled: boolean;
    onAssign: (spoolId: number | null) => void;
}) => (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
        <div className="flex items-center gap-3 flex-1 min-w-0">
            <span
                className="w-8 h-8 shrink-0 rounded-full shadow-inner border border-black/5"
                style={{ backgroundColor: slot.color ?? '#e2e8f0' }}
                title={slot.color ? `Colour in file: ${slot.color}` : 'No colour in file'}
            />
            <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                    {slot.type ?? 'Filament'} <span className="font-normal text-slate-400">· slot {slot.slot}</span>
                </p>
                <p className="text-xs text-slate-500">
                    {grams.toFixed(1)}g needed
                    {slot.spool_remaining_g !== null && ` · ${Math.round(slot.spool_remaining_g)}g left on spool`}
                </p>
                {slot.spool === null && (
                    <p className="text-xs font-medium text-amber-600 mt-0.5">No spool assigned, so it isn't in the filament cost.</p>
                )}
                {slot.spool !== null && !slot.spool_has_price && (
                    <p className="text-xs font-medium text-amber-600 mt-0.5">This spool has no price, so it counts as free.</p>
                )}
            </div>
        </div>
        <select
            disabled={disabled}
            value={slot.spool ?? ''}
            onChange={(e) => onAssign(e.target.value ? Number(e.target.value) : null)}
            className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:border-slate-300 rounded-xl px-3 py-2 outline-none cursor-pointer transition-all sm:w-64 disabled:opacity-50"
        >
            <option value="">Not assigned</option>
            {spools.map(s => (
                <option key={s.id} value={s.id}>
                    {s.color_name} {s.material} ({Math.round(s.weight_remaining_g)}g left)
                </option>
            ))}
        </select>
    </div>
);

const Estimator: React.FC = () => {
    const [printers, setPrinters] = useState<Printer[]>([]);
    const [spools, setSpools] = useState<Spool[]>([]);
    const [estimates, setEstimates] = useState<Estimate[]>([]);
    const [current, setCurrent] = useState<Estimate | null>(null);
    const [printerId, setPrinterId] = useState<number | null>(null);
    const [plateView, setPlateView] = useState<'all' | number>('all');
    const [uploadRules, setUploadRules] = useState<UploadRules | null>(null);

    const [loading, setLoading] = useState(true);
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [updating, setUpdating] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        Promise.all([api.getPrinters(), api.getSpools(), api.getEstimates()])
            .then(([printerList, spoolList, estimateList]) => {
                setPrinters(printerList);
                setSpools(spoolList);
                setEstimates(estimateList);
                setPrinterId(printerList[0]?.id ?? null);
            })
            .catch(() => setError('Failed to load printers and spools.'))
            .finally(() => setLoading(false));
        // Uploads still work without the rules; the server checks every file anyway
        api.getUploadRules().then(setUploadRules).catch(console.error);
    }, []);

    const replaceEstimate = (estimate: Estimate) => {
        setCurrent(estimate);
        setEstimates(prev => prev.map(e => (e.id === estimate.id ? estimate : e)));
    };

    const handleFile = async (file: File) => {
        setError('');
        const upload = trimGcode(file, uploadRules);
        if (uploadRules && upload.size > uploadRules.max_mb * 1024 * 1024) {
            setError(`Files up to ${uploadRules.max_mb} MB are supported.`);
            return;
        }
        setUploadProgress(0);
        try {
            const estimate = await api.createEstimate(upload, file.name, printerId, setUploadProgress);
            setEstimates(prev => [estimate, ...prev]);
            setCurrent(estimate);
            setPlateView('all');
        } catch (err) {
            setError(errorMessage(err, 'Upload failed. Check the file and try again.'));
        } finally {
            setUploadProgress(null);
        }
    };

    const update = async (data: Parameters<typeof api.updateEstimate>[1]) => {
        if (!current) return;
        setUpdating(true);
        setError('');
        try {
            replaceEstimate(await api.updateEstimate(current.id, data));
        } catch (err) {
            if (isNotFound(err)) {
                removeEstimate(current.id);
                setError('This estimate has been deleted.');
            } else {
                setError(errorMessage(err, 'Could not update the estimate.'));
            }
        } finally {
            setUpdating(false);
        }
    };

    const handlePrinterChange = (id: number | null) => {
        setPrinterId(id);
        if (current) update({ printer: id });
    };

    const openEstimate = (estimate: Estimate) => {
        setCurrent(estimate);
        setPrinterId(estimate.printer);
        setPlateView('all');
        setError('');
    };

    const removeEstimate = (id: number) => {
        setEstimates(prev => prev.filter(e => e.id !== id));
        setCurrent(prev => (prev?.id === id ? null : prev));
    };

    const deleteEstimate = async (id: number) => {
        setError('');
        try {
            await api.deleteEstimate(id);
        } catch (err) {
            // Already gone (another tab, or a double click): removing it is all that's left to do
            if (!isNotFound(err)) {
                setError(errorMessage(err, 'Could not delete the estimate.'));
                return;
            }
        }
        removeEstimate(id);
    };

    if (loading) return <div className="p-8 text-center text-gray-500">Loading estimator...</div>;

    const plate = current && plateView !== 'all' ? current.plates.find(p => p.index === plateView) : undefined;
    const usage = plate ?? current?.total;
    const gramsBySlot = new Map<number, number>();
    for (const p of plate ? [plate] : current?.plates ?? []) {
        for (const f of p.filaments) gramsBySlot.set(f.slot, (gramsBySlot.get(f.slot) ?? 0) + f.grams);
    }
    const uploading = uploadProgress !== null;
    const shapeEstimate = current?.source === 'GEOMETRY';

    return (
        <div className="space-y-8">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Cost Estimator</h1>
                    <p className="text-gray-500 mt-1">Upload a model or sliced file to see what a print will cost before you start it.</p>
                </div>
                <label className="flex flex-col gap-1 text-xs font-bold text-gray-400 uppercase tracking-wider">
                    Printer
                    <select
                        value={printerId ?? ''}
                        disabled={updating}
                        onChange={(e) => handlePrinterChange(e.target.value ? Number(e.target.value) : null)}
                        className="text-sm font-semibold normal-case tracking-normal text-slate-700 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500 min-w-56 disabled:opacity-50"
                    >
                        <option value="">No printer (skip electricity)</option>
                        {printers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 space-y-6">
                    {/* Upload */}
                    <label
                        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={(e) => {
                            e.preventDefault();
                            setDragging(false);
                            const file = e.dataTransfer.files[0];
                            if (file && !uploading) handleFile(file);
                        }}
                        className={`flex flex-col items-center justify-center gap-3 p-10 rounded-2xl border-2 border-dashed text-center transition-colors
                            ${uploading ? 'cursor-wait' : 'cursor-pointer'}
                            ${dragging ? 'border-blue-400 bg-blue-50/50' : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50'}`}
                    >
                        <input
                            type="file"
                            accept={uploadRules?.extensions.join(',')}
                            className="hidden"
                            disabled={uploading}
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) handleFile(file);
                            }}
                        />
                        {uploading ? (
                            <>
                                <Loader2 className="animate-spin text-slate-400" size={28} />
                                <p className="text-sm font-semibold text-slate-700">
                                    {uploadProgress < 100 ? `Uploading… ${uploadProgress}%` : 'Working out the estimate…'}
                                </p>
                                <div className="h-1.5 w-48 bg-gray-100 rounded-full overflow-hidden">
                                    <div className="h-full bg-slate-800 rounded-full transition-all" style={{ width: `${uploadProgress}%` }} />
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="p-3 bg-slate-50 rounded-xl text-slate-500">
                                    <Upload size={24} />
                                </div>
                                <p className="text-sm font-semibold text-slate-700">Drop a 3MF, STL or G-code here, or click to choose</p>
                                <p className="text-xs text-gray-400 max-w-md">
                                    MakerWorld downloads work as they are. For exact numbers, slice in Creality Print or OrcaSlicer and upload the G-code instead.
                                </p>
                            </>
                        )}
                    </label>

                    {error && (
                        <div className="flex items-start gap-2 p-4 rounded-xl bg-red-50 border border-red-100 text-sm text-red-700">
                            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    {/* Result */}
                    {current && usage && (
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-6">
                            <div className="flex items-start gap-3">
                                <div className="p-2.5 bg-slate-50 rounded-xl text-slate-500">
                                    <FileText size={20} />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Estimate</p>
                                    <h2 className="text-lg font-bold text-slate-900 truncate">{current.original_name}</h2>
                                </div>
                                {updating && <Loader2 className="animate-spin text-slate-400" size={18} />}
                                <span
                                    className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-md
                                        ${shapeEstimate ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}
                                    title={shapeEstimate
                                        ? "Worked out from the model's shape and print settings"
                                        : "Read from the slicer's own estimate in the file"}
                                >
                                    {shapeEstimate ? 'Quick estimate' : 'From slicer'}
                                </span>
                            </div>

                            {shapeEstimate && (
                                <div className="flex items-start gap-2 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-600">
                                    <Info size={16} className="shrink-0 mt-px text-slate-400" />
                                    <div className="space-y-1">
                                        <p>
                                            This file hasn't been sliced, so these numbers come from the model's shape and the
                                            designer's print settings. Expect them to be within roughly 10–20% of what your slicer shows.
                                        </p>
                                        {current.notes.map(note => <p key={note}>{NOTE_TEXT[note]}</p>)}
                                    </div>
                                </div>
                            )}

                            {current.plates.length > 1 && (
                                <div className="flex flex-wrap gap-2">
                                    {(['all', ...current.plates.map(p => p.index)] as const).map(view => (
                                        <button
                                            key={view}
                                            onClick={() => setPlateView(view)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer
                                                ${plateView === view ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}
                                        >
                                            {view === 'all' ? `All ${current.plates.length} plates` : `Plate ${view}`}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {usage.shortages.map(s => (
                                <div key={s.spool} className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-100 text-sm text-amber-800">
                                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                                    <span>
                                        <strong>{s.spool_name}</strong> needs {s.needed_g}g but only has {Math.round(s.remaining_g)}g left.
                                    </span>
                                </div>
                            ))}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <StatTile label="Print Time" icon={Clock} accent="bg-indigo-50 text-indigo-600">
                                    {shapeEstimate && usage.print_time_seconds ? '≈ ' : ''}{formatDuration(usage.print_time_seconds)}
                                </StatTile>
                                <StatTile label="Filament" icon={Scale} accent="bg-emerald-50 text-emerald-600">
                                    <span>{usage.grams}</span>
                                    <span className="text-xs font-semibold text-slate-500 ml-0.5">g</span>
                                </StatTile>
                                <StatTile label="Total Cost" icon={Coins} accent="bg-violet-50 text-violet-600">
                                    <span className="text-sm font-semibold text-slate-500 mr-0.5">€</span>
                                    <span>{usage.cost.total_cost.toFixed(2)}</span>
                                </StatTile>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm font-medium">
                                <div className="flex justify-between text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-100">
                                    <span>Filament:</span>
                                    <span className="font-bold text-slate-900">€{usage.cost.filament_cost.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-100">
                                    <span>Electricity:</span>
                                    <span className="font-bold text-slate-900">
                                        {current.printer === null ? 'No printer' : `€${usage.cost.electricity_cost.toFixed(2)}`}
                                    </span>
                                </div>
                            </div>

                            <div>
                                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wide">Filaments</h3>
                                <div className="space-y-2">
                                    {current.slots
                                        .filter(slot => gramsBySlot.has(slot.slot))
                                        .map(slot => (
                                            <SlotRow
                                                key={slot.slot}
                                                slot={slot}
                                                grams={gramsBySlot.get(slot.slot) ?? 0}
                                                spools={spools}
                                                disabled={updating}
                                                onAssign={(spoolId) => update({
                                                    assignments: { ...current.assignments, [slot.slot]: spoolId },
                                                })}
                                            />
                                        ))}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* History */}
                <aside className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wide">Recent Estimates</h3>
                    {estimates.length === 0 ? (
                        <p className="text-sm text-gray-400">Your estimates will show up here.</p>
                    ) : (
                        <ul className="space-y-1">
                            {estimates.map(estimate => (
                                <li key={estimate.id} className="group flex items-center gap-2">
                                    <button
                                        onClick={() => openEstimate(estimate)}
                                        className={`flex-1 min-w-0 text-left px-3 py-2 rounded-lg transition-colors cursor-pointer
                                            ${current?.id === estimate.id ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
                                    >
                                        <p className="text-sm font-semibold text-slate-800 truncate">{estimate.original_name}</p>
                                        <p className="text-xs text-slate-400">
                                            {new Date(estimate.created_at).toLocaleDateString()} · €{estimate.total.cost.total_cost.toFixed(2)}
                                        </p>
                                    </button>
                                    <button
                                        onClick={() => deleteEstimate(estimate.id)}
                                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                                        title="Delete estimate"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </aside>
            </div>
        </div>
    );
};

export default Estimator;
