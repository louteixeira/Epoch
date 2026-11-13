import { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrinterLive } from '../api/endpoints';

// How often progress is read from the printer while it's on screen
const LIVE_POLL_MS = 5000;

export const ACTIVE_STATES = ['printing', 'paused'];

// Whether the page is on screen: false while the widget or window is hidden or minimized
export const usePageVisible = () => {
    const [visible, setVisible] = useState(document.visibilityState === 'visible');
    useEffect(() => {
        const update = () => setVisible(document.visibilityState === 'visible');
        document.addEventListener('visibilitychange', update);
        return () => document.removeEventListener('visibilitychange', update);
    }, []);
    return visible;
};

// What each printer is doing, read every few seconds, and only while the page is visible
export const usePrintersLive = (printerIds: number[]) => {
    const visible = usePageVisible();
    const [live, setLive] = useState<Record<number, PrinterLive>>({});
    const key = printerIds.join(',');

    useEffect(() => {
        if (!visible || !key) return;
        const ids = key.split(',').map(Number);
        let cancelled = false;
        let reading = false;
        const read = async () => {
            // A printer that's off answers slowly; never ask again before it has
            if (reading) return;
            reading = true;
            const results = await Promise.all(ids.map(id => api.getPrinterLive(id).catch(() => ({ connected: false }))));
            reading = false;
            if (!cancelled) setLive(Object.fromEntries(ids.map((id, i) => [id, results[i]])));
        };
        read();
        const timer = window.setInterval(read, LIVE_POLL_MS);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [visible, key]);

    return live;
};

// "benchy_PLA_1h2m.gcode" → "benchy_PLA_1h2m"
export const jobName = (filename = '') => filename.split('/').pop()!.replace(/\.(gcode|g|gco)$/i, '') || 'Print';
