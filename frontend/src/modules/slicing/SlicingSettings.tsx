import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../../api/endpoints';
import type { Printer, SlicingSetup } from '../../api/endpoints';
import { errorMessage } from '@/lib/estimates';
import { useModule } from '@/lib/modules';
import { timeAgo } from '@/lib/utils';

// Settings → Modules, under the Slicing switch while it's on: where OrcaSlicer is, and how each
// printer slices, read from the settings of its newest print.
const SlicingSettings: React.FC<{ printers: Printer[] }> = ({ printers }) => {
    const enabled = useModule('slicing');
    const [setup, setSetup] = useState<SlicingSetup | null>(null);
    const [path, setPath] = useState('');
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!enabled) return;
        api.getSlicingSetup()
            .then(found => { setSetup(found); setPath(found.orca_path); })
            .catch(err => setError(errorMessage(err, "Couldn't load the slicing settings.")));
    }, [enabled]);

    if (!enabled || !setup) return error ? <p className="px-5 pb-3 text-sm text-destructive">{error}</p> : null;

    const savePath = async () => {
        setBusy('path');
        setError('');
        try {
            setSetup(await api.setOrcaPath(path));
        } catch (err) {
            setError(errorMessage(err, "Couldn't save the path."));
        } finally {
            setBusy(null);
        }
    };

    const learn = async (printer: Printer) => {
        setBusy(`printer-${printer.id}`);
        setError('');
        try {
            const profile = await api.learnSlicingProfile(printer.id);
            setSetup(prev => prev && { ...prev, profiles: [...prev.profiles.filter(p => p.printer !== printer.id), profile] });
        } catch (err) {
            setError(errorMessage(err, `Couldn't read how ${printer.name} slices.`));
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="px-5 pb-4 space-y-4 text-sm">
            <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">OrcaSlicer</label>
                <div className="flex gap-2">
                    <input
                        type="text"
                        value={path}
                        onChange={e => setPath(e.target.value)}
                        placeholder="Leave empty to find it automatically"
                        className="flex-1 min-w-0 field font-mono"
                    />
                    <button
                        type="button"
                        onClick={savePath}
                        disabled={busy !== null || path === setup.orca_path}
                        className="h-9 px-4 bg-fill hover:bg-fill-strong text-primary font-medium rounded-lg text-sm disabled:opacity-50"
                    >
                        Save
                    </button>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground break-all">
                    {setup.orca_found
                        ? `Using ${setup.orca_version ?? 'OrcaSlicer'} at ${setup.orca_found}`
                        : 'OrcaSlicer wasn\u2019t found. Install it from github.com/SoftFever/OrcaSlicer, or enter where orca-slicer is.'}
                </p>
            </div>

            <div>
                <p className="text-[11px] font-medium text-muted-foreground mb-1">How each printer slices</p>
                <div className="rounded-xl bg-fill divide-y divide-border">
                    {printers.map(printer => {
                        const profile = setup.profiles.find(p => p.printer === printer.id);
                        const reading = busy === `printer-${printer.id}`;
                        return (
                            <div key={printer.id} className="flex items-center gap-3 px-3 py-2.5">
                                <div className="min-w-0 flex-1">
                                    <div className="font-medium text-foreground truncate">{printer.name}</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                        {profile
                                            ? <><CheckCircle2 size={12} className="inline -mt-0.5 mr-1 text-success" />{profile.process ?? 'Settings'} · from {profile.source_filename} · {timeAgo(profile.updated_at)}</>
                                            : 'Not read yet: Epoch copies the settings of its newest print'}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => learn(printer)}
                                    disabled={busy !== null || !printer.moonraker_host}
                                    title={printer.moonraker_host ? undefined : 'Set its address first'}
                                    className="shrink-0 h-8 px-3 bg-card hover:bg-fill-strong text-primary font-medium rounded-lg text-xs flex items-center gap-1.5 disabled:opacity-50"
                                >
                                    {reading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                                    {profile ? 'Read again' : 'Read from latest print'}
                                </button>
                            </div>
                        );
                    })}
                </div>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    );
};

export default SlicingSettings;
