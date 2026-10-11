import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { api } from '../api/endpoints';
import type { PrinterSlot, Spool } from '../api/endpoints';

interface Props {
    printerId: number;
    spools: Spool[];
}

// The slots of the printer's multi-filament unit: what it reports in each, and the spool each is linked to.
// Renders nothing for printers without one.
const PrinterSlots: React.FC<Props> = ({ printerId, spools }) => {
    const [slots, setSlots] = useState<PrinterSlot[]>([]);
    const [connected, setConnected] = useState(true);
    const [savingCode, setSavingCode] = useState<string | null>(null);
    const [error, setError] = useState('');

    const show = (data: { connected: boolean; slots: PrinterSlot[] }) => {
        setSlots(data.slots);
        setConnected(data.connected);
    };

    useEffect(() => {
        api.getPrinterSlots(printerId).then(show).catch(console.error);
    }, [printerId]);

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
        return spool ? `${spool.color_name} ${spool.material}` : null;
    };

    // Why a link may be out of date, going by what the printer reports
    const mismatch = (slot: PrinterSlot) => {
        const linked = spools.find(s => s.id === slot.spool);
        if (!connected || !linked) return null;
        if (!slot.material) return 'The printer reports this slot as empty.';
        if (slot.material.toUpperCase() !== linked.material.toUpperCase()) return `The printer reports ${slot.material} in this slot.`;
        return null;
    };

    return (
        <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 space-y-3">
            <div className="flex items-center gap-3">
                <Layers className="text-gray-400" size={20} />
                <div>
                    <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider">Filament Slots</span>
                    <span className="block text-xs text-gray-500 mt-0.5">
                        {connected
                            ? 'Link each slot to its spool. Linked spools are matched first when prints are imported or estimated.'
                            : "The printer can't be reached, so only the linked slots are shown."}
                    </span>
                </div>
            </div>

            <div className="space-y-2">
                {slots.map(slot => {
                    const suggestion = slot.spool === null ? spoolName(slot.suggested_spool) : null;
                    const warning = mismatch(slot);
                    return (
                        <div key={slot.code} className="bg-white rounded-lg border border-gray-100 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="w-9 text-xs font-bold text-gray-500 font-mono">{slot.code}</span>
                                <div className="flex items-center gap-2 w-36">
                                    <div
                                        className={`w-3.5 h-3.5 rounded-full border border-black/10 ${slot.color ? '' : 'border-dashed border-gray-300'}`}
                                        style={{ backgroundColor: slot.color || undefined }}
                                    />
                                    {slot.material ? (
                                        <span className="text-sm text-gray-900">
                                            <span className="font-bold">{slot.material}</span>{' '}
                                            <span className="text-xs text-gray-400 font-mono">{slot.color}</span>
                                        </span>
                                    ) : (
                                        <span className="text-sm text-gray-400">{connected ? 'Empty' : 'Unknown'}</span>
                                    )}
                                </div>
                                <select
                                    value={slot.spool ?? ''}
                                    disabled={savingCode === slot.code}
                                    onChange={e => link(slot.code, e.target.value ? Number(e.target.value) : null)}
                                    className="flex-1 min-w-[140px] bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all disabled:opacity-50"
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
                                        className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:bg-blue-50 border border-blue-200/60 px-2.5 py-1 rounded-full transition-all cursor-pointer disabled:opacity-50"
                                    >
                                        Link {suggestion}
                                    </button>
                                )}
                            </div>
                            {warning && <p className="text-xs text-amber-700 font-medium mt-1.5">{warning}</p>}
                        </div>
                    );
                })}
            </div>
            {error && <p className="text-xs text-red-500 font-semibold">{error}</p>}
        </div>
    );
};

export default PrinterSlots;
