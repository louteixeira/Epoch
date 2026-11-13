import React from 'react';
import { Maximize2 } from 'lucide-react';
import type { Printer, PrinterLive } from '../api/endpoints';
import CameraView from '../components/CameraView';
import LiveProgress from '../components/LiveProgress';
import { appLink } from '@/lib/links';
import { jobName } from '@/lib/live';
import { openInApp } from '@/lib/shell';

// One printer's print under way: its camera, and how far along it is. Clicking opens
// the large view in Epoch's main window.
const NowPrinting: React.FC<{ printer: Printer; live: PrinterLive; showPrinterName: boolean }> = ({ printer, live, showPrinterName }) => (
    <div className="bg-card rounded-xl shadow-card overflow-hidden">
        <button
            onClick={() => openInApp(appLink('live', printer.id))}
            className="group relative block w-full"
            aria-label={`Watch ${printer.name} in Epoch`}
        >
            <CameraView printerId={printer.id} className="aspect-video" />
            <span className="absolute top-2 right-2 p-1 rounded-md bg-black/40 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                <Maximize2 size={14} />
            </span>
        </button>
        <div className="px-3 py-2.5 space-y-1.5">
            <p className="text-sm font-medium text-foreground truncate">
                {showPrinterName && <span className="text-subtle font-normal">{printer.name} · </span>}
                {jobName(live.filename)}
            </p>
            <LiveProgress live={live} />
        </div>
    </div>
);

export default NowPrinting;
