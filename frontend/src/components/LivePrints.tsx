import React, { useEffect, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Printer, PrinterLive } from '../api/endpoints';
import CameraView from '../modules/camera/CameraView';
import LiveProgress from './LiveProgress';
import { CloseButton } from './SheetHeader';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ACTIVE_STATES, jobName, usePrintersLive } from '@/lib/live';
import { useModule } from '@/lib/modules';
import { cn } from '@/lib/utils';

// A print under way: its camera, small, and how far along it is. Clicking the camera
// enlarges it; the small one stops while the large one plays, so the printer sends one stream.
// With the camera module off, only the progress.
const NowPrintingCard: React.FC<{ printer: Printer; live: PrinterLive; camera: boolean; expanded: boolean; onExpand: () => void }> = ({ printer, live, camera, expanded, onExpand }) => (
    <section className="bg-card rounded-2xl shadow-card overflow-hidden flex flex-col sm:flex-row">
        {camera && (
            <button
                onClick={onExpand}
                className="group relative shrink-0 w-full sm:w-64 aspect-video bg-black"
                aria-label={`Watch ${printer.name} full screen`}
            >
                {!expanded && <CameraView printerId={printer.id} className="absolute inset-0" />}
                <span className="absolute top-2 right-2 p-1 rounded-md bg-black/40 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                    <Maximize2 size={14} />
                </span>
            </button>
        )}
        <div className="min-w-0 flex-1 p-5 flex flex-col justify-center gap-3">
            <div className="min-w-0">
                <div className="text-[13px] font-medium text-muted-foreground truncate">Now printing on {printer.name}</div>
                <div className="font-semibold truncate mt-0.5">{jobName(live.filename)}</div>
            </div>
            <LiveProgress live={live} />
        </div>
    </section>
);

// The Overview's prints under way, one card each, shown only while a printer prints or is
// paused. Printers are read only while the Overview is on screen. expandId (from the
// tray's Now Printing card) opens that printer's camera large once it's found printing.
const LivePrints: React.FC<{ expandId?: number | null }> = ({ expandId = null }) => {
    const [printers, setPrinters] = useState<Printer[]>([]);
    const [expanded, setExpanded] = useState<number | null>(expandId);
    const camera = useModule('camera');

    useEffect(() => {
        api.getPrinters().then(setPrinters).catch(() => setPrinters([]));
    }, []);

    const live = usePrintersLive(printers.filter(p => p.moonraker_host).map(p => p.id));
    const printing = printers.filter(p => ACTIVE_STATES.includes(live[p.id]?.state ?? ''));
    const large = camera ? printing.find(p => p.id === expanded) : undefined;
    if (!printing.length) return null;

    return (
        <div className={cn('grid grid-cols-1 gap-4', printing.length > 1 && 'xl:grid-cols-2')}>
            {printing.map(printer => (
                <NowPrintingCard
                    key={printer.id}
                    printer={printer}
                    live={live[printer.id]}
                    camera={camera}
                    expanded={large?.id === printer.id}
                    onExpand={() => setExpanded(printer.id)}
                />
            ))}
            <Dialog open={!!large} onOpenChange={open => !open && setExpanded(null)}>
                <DialogContent showCloseButton={false} className="max-w-6xl sm:max-w-6xl p-0 gap-0 overflow-hidden">
                    {large && (
                        <>
                            <CameraView printerId={large.id} className="aspect-video max-h-[calc(100dvh-9rem)]" />
                            <div className="px-5 py-4 flex items-center gap-4">
                                <div className="min-w-0 flex-1 space-y-1.5">
                                    <DialogTitle className="text-sm font-semibold truncate">
                                        <span className="text-muted-foreground font-medium">{large.name} · </span>
                                        {jobName(live[large.id].filename)}
                                    </DialogTitle>
                                    <LiveProgress live={live[large.id]} />
                                </div>
                                <CloseButton onClick={() => setExpanded(null)} />
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default LivePrints;
