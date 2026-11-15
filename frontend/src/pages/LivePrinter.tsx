import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Printer } from '../api/endpoints';
import CameraView from '../components/CameraView';
import LiveProgress from '../components/LiveProgress';
import PageHeader from '../components/PageHeader';
import SegmentedControl from '../components/SegmentedControl';
import { ACTIVE_STATES, jobName, usePrintersLive } from '@/lib/live';

// A printer's camera, large, with its print's progress. Opened from the widget's
// Now Printing card; it reads the printer only while it's on screen.
const LivePrinter: React.FC<{ printerId: number | null }> = ({ printerId }) => {
    const [printers, setPrinters] = useState<Printer[] | null>(null);
    const [chosen, setChosen] = useState<number | null>(printerId);

    useEffect(() => {
        api.getPrinters().then(setPrinters).catch(() => setPrinters([]));
    }, []);

    const watchable = (printers ?? []).filter(p => p.moonraker_host || p.camera_url);
    const printer = watchable.find(p => p.id === chosen) ?? watchable[0];
    const live = usePrintersLive(printer ? [printer.id] : [])[printer?.id ?? -1];
    const printing = live && ACTIVE_STATES.includes(live.state ?? '');

    const status = !live ? 'Connecting…'
        : !live.connected ? `Can't reach ${printer!.name}`
        : printing ? jobName(live.filename)
        : live.state === 'complete' ? `Finished ${jobName(live.filename)}`
        : 'Not printing';

    return (
        <div className="space-y-6">
            <PageHeader title="Live" subtitle={printer ? `${printer.name} · ${status}` : undefined}>
                {watchable.length > 1 && (
                    <SegmentedControl
                        value={printer!.id}
                        onChange={setChosen}
                        segments={watchable.map(p => ({ value: p.id, label: p.name }))}
                    />
                )}
            </PageHeader>
            {!printers ? (
                <div className="flex justify-center py-20"><Loader2 className="animate-spin text-subtle" size={24} /></div>
            ) : !printer ? (
                <p className="text-sm text-muted-foreground">Add a printer in Settings to watch it here.</p>
            ) : (
                <div className="bg-card rounded-2xl shadow-card overflow-hidden max-w-5xl">
                    <CameraView key={printer.id} printerId={printer.id} className="aspect-video" />
                    {printing && <LiveProgress live={live} className="px-5 py-4" />}
                </div>
            )}
        </div>
    );
};

export default LivePrinter;
