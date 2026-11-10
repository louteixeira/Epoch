import React, { useCallback, useEffect, useState } from 'react';
import { Layers, Repeat } from 'lucide-react';
import { api } from '../api/endpoints';
import type { PrinterSlot, Spool } from '../api/endpoints';
import { slotMismatch, spoolLabel } from '@/lib/spools';
import SwapSpoolModal from './SwapSpoolModal';
import type { SwapTarget } from './SwapSpoolModal';

interface Props {
    printerId: number;
    spools: Spool[];
    // A swap changes spool weights and may archive one, so the inventory needs reloading
    onSwapped?: () => void;
}

// The slots of the printer's multi-filament unit: what it reports in each, and the spool each is linked to.
// Renders nothing for printers without one.
const PrinterSlots: React.FC<Props> = ({ printerId, spools, onSwapped }) => {
    const [slots, setSlots] = useState<PrinterSlot[]>([]);
    const [connected, setConnected] = useState(true);
    const [savingCode, setSavingCode] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [swapping, setSwapping] = useState<SwapTarget | null>(null);

    const show = (data: { connected: boolean; slots: PrinterSlot[] }) => {
        setSlots(data.slots);
        setConnected(data.connected);
    };

    const reload = useCallback(() => {
        api.getPrinterSlots(printerId).then(show).catch(console.error);
    }, [printerId]);

    useEffect(reload, [reload]);

    const link = async (code: string, spool: number | null) => {
        setSavingCode(code);
        setError('');
        try {
            show(await api.setPrinterSlot(printerId, code, spool));
        } catch (err) {
            console.error("Failed to link slot", err);
            setError("Failed to save the slot.");
        } finally {
            setSavingCode(null);
        }
    };

    if (slots.length === 0) return null;

    const spoolName = (id: number | null) => {
        const spool = spools.find(s => s.id === id);
        return spool ? spoolLabel(spool) : null;
    };

    const mismatch = (slot: PrinterSlot) => slotMismatch(slot, spools.find(s => s.id === slot.spool), connected);

    return (
        <div className="bg-fill p-4 rounded-xl space-y-3">
            <div className="flex items-center gap-3">
                <Layers className="text-muted-foreground" size={20} />
                <div>
                    <span className="block text-xs font-medium text-muted-foreground">Filament Slots</span>
                    <span className="block text-xs text-muted-foreground mt-0.5">
                        {connected
                            ? 'Link each slot to its spool. Linked spools are matched first when jobs are imported and prints estimated.'
                            : "The printer can't be reached, so only the linked slots are shown."}
                    </span>
                </div>
            </div>

            <div className="space-y-2">
                {slots.map(slot => {
                    const suggestion = slot.spool === null ? spoolName(slot.suggested_spool) : null;
                    const linked = spools.find(s => s.id === slot.spool);
                    const warning = mismatch(slot) ?? (slot.probably_ran_out && linked
                        ? `${spoolLabel(linked)} is about used up. If you've replaced it, record the swap.`
                        : null);
                    return (
                        <div key={slot.code} className="bg-card rounded-lg px-3 py-2 shadow-card">
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="w-9 text-xs font-medium text-muted-foreground font-mono">{slot.code}</span>
                                <div className="flex items-center gap-2 w-36">
                                    <div
                                        className={`w-3.5 h-3.5 rounded-full border border-black/10 ${slot.color ? '' : 'border-dashed border-border'}`}
                                        style={{ backgroundColor: slot.color || undefined }}
                                    />
                                    {slot.material ? (
                                        <span className="text-sm text-foreground">
                                            <span className="font-semibold">{slot.material}</span>{' '}
                                            <span className="text-xs text-subtle font-mono">{slot.color}</span>
                                        </span>
                                    ) : (
                                        <span className="text-sm text-subtle">{connected ? 'Empty' : 'Unknown'}</span>
                                    )}
                                </div>
                                <select
                                    value={slot.spool ?? ''}
                                    disabled={savingCode === slot.code}
                                    onChange={e => link(slot.code, e.target.value ? Number(e.target.value) : null)}
                                    className="flex-1 min-w-[140px] field py-1.5"
                                >
                                    <option value="">-- No spool linked --</option>
                                    {spools.map(s => (
                                        <option key={s.id} value={s.id}>{s.color_name} ({s.material})</option>
                                    ))}
                                </select>
                                {suggestion && (
                                    <button
                                        onClick={() => link(slot.code, slot.suggested_spool)}
                                        disabled={savingCode === slot.code}
                                        className="text-xs font-medium text-primary bg-primary/10 hover:bg-primary/15 px-2.5 py-1 rounded-full disabled:opacity-50"
                                    >
                                        Link {suggestion}
                                    </button>
                                )}
                                {linked && (
                                    <button
                                        onClick={() => setSwapping({ printerId, code: slot.code, old: linked, suggested: slot.suggested_spool })}
                                        disabled={savingCode === slot.code}
                                        className="flex items-center gap-1 text-xs font-medium text-primary bg-primary/10 hover:bg-primary/15 px-2.5 py-1 rounded-full disabled:opacity-50"
                                        title="The spool in this slot was replaced"
                                    >
                                        <Repeat size={12} />
                                        Swapped…
                                    </button>
                                )}
                            </div>
                            {warning && <p className="text-xs text-warning font-medium mt-1.5">{warning}</p>}
                        </div>
                    );
                })}
            </div>
            {error && <p className="text-xs text-destructive font-semibold">{error}</p>}
            <SwapSpoolModal target={swapping} spools={spools} onClose={() => setSwapping(null)} onSwapped={() => { reload(); onSwapped?.(); }} />
        </div>
    );
};

export default PrinterSlots;
