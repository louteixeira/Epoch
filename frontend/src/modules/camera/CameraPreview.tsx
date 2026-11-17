import React, { useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import CameraView from './CameraView';
import { api } from '../../api/endpoints';
import type { PrinterCamera } from '../../api/endpoints';
import { cn } from '@/lib/utils';

// Under the Camera field: which camera Epoch uses, so an empty field isn't a mystery.
// Keyed on the saved address, so a save asks again.
export const CameraFound: React.FC<{ printerId: number; typed: string }> = ({ printerId, typed }) => {
    const [camera, setCamera] = useState<PrinterCamera | null>(null);

    useEffect(() => {
        let cancelled = false;
        api.getPrinterCamera(printerId)
            .then(found => !cancelled && setCamera(found))
            .catch(() => !cancelled && setCamera({ kind: null, url: null, source: null }));
        return () => {
            cancelled = true;
        };
    }, [printerId]);

    const text = typed.trim() ? 'Using the address you entered'
        : !camera ? 'Looking for the camera…'
        : !camera.url ? 'No camera found. Enter its address above if it has one'
        : camera.source === 'moonraker' ? `Using the camera Moonraker lists: ${camera.url}`
        : camera.kind === 'creality' ? `Using Creality camera at ${new URL(camera.url).host} (found automatically)`
        : `Using MJPEG stream at ${camera.url} (found automatically)`;
    return <p className="mt-1 text-[11px] text-muted-foreground break-all">{text}</p>;
};

// A printer's camera in Settings, to check it and its Camera address. It streams only after
// "Show camera", only while on screen (scrolled away or the page hidden, the stream closes and
// comes back with it), and stops on "Hide" or leaving Settings. Saving a new address reconnects.
const CameraPreview: React.FC<{ printerId: number; savedUrl: string }> = ({ printerId, savedUrl }) => {
    const box = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [onScreen, setOnScreen] = useState(false);

    useEffect(() => {
        if (!open) return;
        const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
        observer.observe(box.current!);
        return () => observer.disconnect();
    }, [open]);

    return (
        <div ref={box} className={cn('relative aspect-video rounded-lg overflow-hidden', open && 'bg-black')}>
            {open ? (
                <>
                    {onScreen && <CameraView key={savedUrl} printerId={printerId} className="absolute inset-0" />}
                    <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="absolute top-2 right-2 h-6 px-2.5 rounded-full bg-black/50 hover:bg-black/70 text-white text-[11px] font-medium"
                    >
                        Hide
                    </button>
                </>
            ) : (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="absolute inset-0 bg-card hover:bg-fill-strong text-muted-foreground hover:text-foreground flex flex-col items-center justify-center gap-1.5 text-xs font-medium"
                >
                    <Video size={20} strokeWidth={1.75} />
                    Show camera
                </button>
            )}
        </div>
    );
};

export default CameraPreview;
