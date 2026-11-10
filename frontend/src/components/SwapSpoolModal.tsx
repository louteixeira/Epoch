import React, { useState } from 'react';
import { Repeat } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogDescription,
    AlertDialogFooter,
} from '@/components/ui/alert-dialog';
import { api } from '../api/endpoints';
import type { Spool, SpoolSwap } from '../api/endpoints';
import { spoolLabel } from '@/lib/spools';
import { cn } from '@/lib/utils';

export interface SwapTarget {
    printerId: number;
    code: string;
    old: Spool;
    // The best guess for what went in instead
    suggested: number | null;
    // A swap noticed later: it happened just before this print
    sinceJob?: { id: number; name: string };
}

interface Props {
    target: SwapTarget | null;
    spools: Spool[];
    onClose: () => void;
    onSwapped: () => void;
}

// Records that the spool in a slot was replaced: which spool went in, and whether the
// old one ran out (it leaves the inventory) or was only set aside.
const SwapSpoolModal: React.FC<Props> = ({ target, spools, onClose, onSwapped }) => {
    const [spool, setSpool] = useState<number | null>(null);
    const [ranOut, setRanOut] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [shown, setShown] = useState<SwapTarget | null>(null);

    // Each opening starts from the suggestion
    if (target && target !== shown) {
        setShown(target);
        setSpool(target.suggested);
        setRanOut(true);
        setError('');
    }
    if (!target) return null;

    const candidates = spools.filter(s => s.id !== target.old.id);

    const save = async () => {
        if (!spool) return;
        setSaving(true);
        setError('');
        const swap: SpoolSwap = target.sinceJob
            ? { spool, ran_out: ranOut, old_spool: target.old.id, since_job: target.sinceJob.id }
            : { spool, ran_out: ranOut, code: target.code };
        try {
            await api.swapSpool(target.printerId, swap);
            onSwapped();
            onClose();
        } catch (err) {
            console.error('Failed to record the swap', err);
            setError("Couldn't save the swap.");
        } finally {
            setSaving(false);
        }
    };

    const choice = (value: boolean, label: string, detail: string) => (
        <button
            type="button"
            onClick={() => setRanOut(value)}
            className={cn(
                'flex-1 text-left rounded-xl px-3 py-2.5 ring-1 ring-inset',
                ranOut === value ? 'bg-primary/10 ring-primary text-foreground' : 'bg-fill ring-transparent text-muted-foreground',
            )}
        >
            <span className="block text-sm font-medium">{label}</span>
            <span className="block text-xs mt-0.5">{detail}</span>
        </button>
    );

    return (
        <AlertDialog open onOpenChange={(open: boolean) => !open && onClose()}>
            <AlertDialogContent className="w-full max-w-sm sm:max-w-sm p-6 gap-0">
                <AlertDialogHeader className="place-items-center text-center sm:group-data-[size=default]/alert-dialog-content:place-items-center sm:group-data-[size=default]/alert-dialog-content:text-center gap-2">
                    <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-1">
                        <Repeat size={22} />
                    </div>
                    <AlertDialogTitle className="text-lg font-semibold m-0">Swap the spool in {target.code}</AlertDialogTitle>
                    <AlertDialogDescription className="text-muted-foreground text-sm leading-relaxed m-0">
                        {target.sinceJob
                            ? <>{spoolLabel(target.old)} came out just before <span className="font-medium text-foreground">{target.sinceJob.name}</span>. That print and the ones after it move to the new spool.</>
                            : <>{spoolLabel(target.old)} came out. Prints from now on use the new spool.</>}
                    </AlertDialogDescription>
                </AlertDialogHeader>

                <label className="block mt-5 text-xs font-medium text-muted-foreground" htmlFor="swap-spool">Now in the slot</label>
                <select
                    id="swap-spool"
                    value={spool ?? ''}
                    onChange={e => setSpool(e.target.value ? Number(e.target.value) : null)}
                    className="mt-1.5 w-full field py-2"
                >
                    <option value="">Choose a spool…</option>
                    {candidates.map(s => (
                        <option key={s.id} value={s.id}>{s.color_name} {s.material} ({s.brand}, {Math.round(s.weight_remaining_g)}g left)</option>
                    ))}
                </select>

                <p className="mt-4 text-xs font-medium text-muted-foreground">{spoolLabel(target.old)}</p>
                <div className="flex gap-2 mt-1.5 mb-6">
                    {choice(true, 'Ran out', 'Leaves the inventory')}
                    {choice(false, 'Set aside', 'Stays in the inventory')}
                </div>

                {error && <p className="text-xs text-destructive font-medium mt-3 text-center">{error}</p>}

                <AlertDialogFooter className="flex flex-row gap-3 mt-6 m-0 p-0">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="flex-1 h-11 bg-fill hover:bg-fill-strong disabled:opacity-50 text-foreground font-medium rounded-xl text-[15px]"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={save}
                        disabled={saving || !spool}
                        className="flex-1 h-11 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground font-semibold rounded-xl text-[15px]"
                    >
                        {saving ? 'Saving…' : 'Swap'}
                    </button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

export default SwapSpoolModal;
