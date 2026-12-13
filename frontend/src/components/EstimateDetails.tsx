import React, { useState } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, Clock, Coins, Info, Scale } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Estimate, EstimateNote, EstimateSlot, Printer, Spool } from '../api/endpoints';
import SegmentedControl from './SegmentedControl';
import StatTile from './StatTile';
import { UNKNOWN_COLOR } from '@/lib/utils';
import { errorMessage, formatDuration } from '@/lib/estimates';
import Money from '@/components/Money';

const NOTE_TEXT: Record<EstimateNote, string> = {
    supports: "It uses supports, which aren't counted, so expect a little more filament and time.",
    purge: "It's multi-colour; the filament purged when switching colours isn't counted.",
    painted: "It has painted colours, which are counted under each part's main filament.",
    cutouts: "Some cut-out parts couldn't be applied, so the filament may be overestimated.",
    stl_defaults: 'STL files have no print settings, so 2 walls, 15% infill and 0.2 mm layers are assumed.',
};

const SlotRow = ({ slot, grams, spools, disabled, onAssign }: {
    slot: EstimateSlot;
    grams: number;
    spools: Spool[];
    disabled: boolean;
    onAssign: (spoolId: number | null) => void;
}) => (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
            <span
                className="w-8 h-8 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]"
                style={{ backgroundColor: slot.color ?? UNKNOWN_COLOR }}
                title={slot.color ? `Colour in file: ${slot.color}` : 'No colour in file'}
            />
            <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                    {slot.type ?? 'Filament'} <span className="font-normal text-muted-foreground">· slot {slot.slot}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                    {grams.toFixed(1)}g needed
                    {slot.spool_remaining_g !== null && ` · ${Math.round(slot.spool_remaining_g)}g left on spool`}
                </p>
                {slot.spool === null && (
                    <p className="text-xs font-medium text-warning mt-0.5">No spool assigned, so it isn't in the filament cost.</p>
                )}
                {slot.spool !== null && !slot.spool_has_price && (
                    <p className="text-xs font-medium text-warning mt-0.5">This spool has no price, so it counts as free.</p>
                )}
            </div>
        </div>
        <select
            disabled={disabled}
            value={slot.spool ?? ''}
            onChange={(e) => onAssign(e.target.value ? Number(e.target.value) : null)}
            className="field sm:w-64 bg-card"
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

interface Props {
    estimate: Estimate;
    printers: Printer[];
    spools: Spool[];
    // After the printer or a spool changed
    onChange: (estimate: Estimate) => void;
}

// What a print will take: time, filament and cost, for all plates or one, with the
// printer and the spool feeding each filament to choose
const EstimateDetails: React.FC<Props> = ({ estimate, printers, spools, onChange }) => {
    const [plateView, setPlateView] = useState<'all' | number>('all');
    const [updating, setUpdating] = useState(false);
    const [error, setError] = useState('');

    const update = async (data: Parameters<typeof api.updateEstimate>[1]) => {
        setUpdating(true);
        setError('');
        try {
            onChange(await api.updateEstimate(estimate.id, data));
        } catch (err) {
            setError(isAxiosError(err) && err.response?.status === 404
                ? 'This estimate has been deleted.'
                : errorMessage(err, 'Could not update the estimate.'));
        } finally {
            setUpdating(false);
        }
    };

    const plate = plateView !== 'all' ? estimate.plates.find(p => p.index === plateView) : undefined;
    const usage = plate ?? estimate.total;
    const gramsBySlot = new Map<number, number>();
    for (const p of plate ? [plate] : estimate.plates) {
        for (const f of p.filaments) gramsBySlot.set(f.slot, (gramsBySlot.get(f.slot) ?? 0) + f.grams);
    }
    const approximate = !['METADATA', 'SLICED'].includes(estimate.source);

    return (
        <div className="space-y-6">
            <label className="flex flex-col gap-1 text-[13px] font-medium text-muted-foreground">
                Printer
                <select
                    value={estimate.printer ?? ''}
                    disabled={updating}
                    onChange={(e) => update({ printer: e.target.value ? Number(e.target.value) : null })}
                    className="field font-medium"
                >
                    <option value="">No printer (skip electricity)</option>
                    {printers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
            </label>

            {error && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-destructive/10 text-sm text-destructive">
                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    <span>{error}</span>
                </div>
            )}

            {estimate.source === 'GEOMETRY' && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-fill text-[13px] text-muted-foreground">
                    <Info size={16} className="shrink-0 mt-px text-subtle" />
                    <div className="space-y-1">
                        <p>
                            This file hasn't been sliced, so these numbers come from the model's shape and the
                            designer's print settings. Expect them to be within roughly 10–20% of what your slicer shows.
                        </p>
                        {estimate.notes.map(note => <p key={note}>{NOTE_TEXT[note]}</p>)}
                    </div>
                </div>
            )}
            {estimate.source === 'MAKERWORLD' && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-fill text-[13px] text-muted-foreground">
                    <Info size={16} className="shrink-0 mt-px text-subtle" />
                    <p>
                        These numbers are the designer's, sliced for a Bambu printer, so the time is a guide.
                        Drop your own sliced file on the card for exact numbers.
                    </p>
                </div>
            )}

            {estimate.plates.length > 1 && (
                <SegmentedControl
                    segments={(['all', ...estimate.plates.map(p => p.index)] as const).map(view => ({
                        value: view,
                        label: view === 'all' ? `All ${estimate.plates.length} Plates` : `Plate ${view}`,
                    }))}
                    value={plateView}
                    onChange={setPlateView}
                />
            )}

            {usage.shortages.map(s => (
                <div key={s.spool} className="flex items-start gap-2 p-3 rounded-xl bg-warning/10 text-sm text-warning">
                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    <span>
                        <strong>{s.spool_name}</strong> needs {s.needed_g}g but only has {Math.round(s.remaining_g)}g left.
                    </span>
                </div>
            ))}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatTile label="Print Time" icon={Clock}>
                    {approximate && usage.print_time_seconds ? '≈ ' : ''}{formatDuration(usage.print_time_seconds)}
                </StatTile>
                <StatTile label="Filament" icon={Scale}>
                    {usage.grams}g
                </StatTile>
                <StatTile label="Total Cost" icon={Coins}>
                    <Money amount={usage.cost.total_cost} />
                </StatTile>
            </div>

            <div className="bg-fill rounded-xl divide-y divide-border text-sm">
                <div className="flex justify-between px-4 py-2.5">
                    <span className="text-muted-foreground">Filament Cost</span>
                    <span className="font-medium text-foreground tabular-nums"><Money amount={usage.cost.filament_cost} /></span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                    <span className="text-muted-foreground">Electricity Cost</span>
                    <span className="font-medium text-foreground tabular-nums">
                        {estimate.printer === null ? 'No printer' : <Money amount={usage.cost.electricity_cost} />}
                    </span>
                </div>
            </div>

            <div>
                <h3 className="text-[13px] font-medium text-muted-foreground px-4 mb-1.5">Filaments</h3>
                <div className="bg-fill rounded-xl divide-y divide-border">
                    {estimate.slots
                        .filter(slot => gramsBySlot.has(slot.slot))
                        .map(slot => (
                            <SlotRow
                                key={slot.slot}
                                slot={slot}
                                grams={gramsBySlot.get(slot.slot) ?? 0}
                                spools={spools}
                                disabled={updating}
                                onAssign={(spoolId) => update({ assignments: { ...estimate.assignments, [slot.slot]: spoolId } })}
                            />
                        ))}
                </div>
            </div>
        </div>
    );
};

export default EstimateDetails;
