import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppWindow, Loader2, RotateCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/endpoints';
import type { PrintJob, Printer, Spool } from '../api/endpoints';
import AppIcon from '../components/AppIcon';
import { appLink } from '@/lib/links';
import { openInApp } from '@/lib/shell';
import { cn, timeAgo } from '@/lib/utils';
import Attention from './Attention';
import type { PrinterFilament } from './Attention';
import EstimateDrop from './EstimateDrop';
import NowPrinting from './NowPrinting';
import { ACTIVE_STATES, usePrintersLive } from '@/lib/live';
import { useMoney } from '@/lib/currency';

// Opening the widget reloads it, but not again within this long (focus and visibility both fire)
const RELOAD_GAP_MS = 5000;
// Opening it also syncs, quietly, printers whose history is older than this, at most once per
// this long. Prints that end while the app runs are synced as they end (backend/portfolio/printer_watch.py)
const AUTO_SYNC_AFTER_MS = 5 * 60 * 1000;
// Prints needing a spool shown here; the rest are a link to Creations
const PRINTS_SHOWN = 3;

interface WidgetData {
    printers: Printer[];
    spools: Spool[];
    needingSpool: PrintJob[];
    needingSpoolCount: number;
    lastPrint: PrintJob | null;
    filament: PrinterFilament[];
    needingVerdict: PrintJob[];
}

const syncable = (printers: Printer[]) => printers.filter(p => p.moonraker_host);

const isStale = (printer: Printer) =>
    !printer.last_synced_at || Date.now() - new Date(printer.last_synced_at).getTime() > AUTO_SYNC_AFTER_MS;

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section>
        <h2 className="px-1 mb-1.5 text-[13px] font-medium text-muted-foreground">{title}</h2>
        {children}
    </section>
);

// When the least recently synced printer was synced, or null if one never was
const oldestSync = (printers: Printer[]) => {
    const times = syncable(printers).map(p => p.last_synced_at);
    if (!times.length || times.some(t => !t)) return null;
    return times.map(t => new Date(t!).getTime()).reduce((a, b) => Math.min(a, b));
};

interface SyncState {
    running: boolean;
    // Printers the last sync couldn't reach
    failed: string[];
    // Started by opening the widget, not by Sync now: no progress text, and a printer
    // that's off (as one often is) is mentioned in passing, not as a warning
    quiet: boolean;
}

const SyncBar: React.FC<{ data: WidgetData; sync: SyncState; onSync: () => void }> = ({ data, sync, onSync }) => {
    const synced = oldestSync(data.printers);
    const { lastPrint } = data;
    const money = useMoney();
    const { running, failed, quiet } = sync;
    const syncedText = synced ? `History synced ${timeAgo(synced)}` : 'History not synced yet';
    return (
        <div className="px-1 space-y-0.5">
            <div className="flex items-center justify-between gap-2">
                <p className={cn('text-xs truncate', failed.length && !quiet ? 'text-warning font-medium' : 'text-muted-foreground')}>
                    {running && !quiet ? 'Syncing print history…'
                        : failed.length && !quiet ? `Couldn't reach ${failed.join(', ')}`
                        : failed.length ? `${syncedText} · ${failed.join(', ')} offline`
                        : syncedText}
                </p>
                <button
                    onClick={onSync}
                    disabled={running}
                    className="shrink-0 flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50 disabled:no-underline"
                >
                    <RotateCw size={12} className={cn(running && 'animate-spin')} />
                    Sync now
                </button>
            </div>
            {lastPrint && (
                <button
                    onClick={() => openInApp(appLink('creations'))}
                    className="block w-full text-left text-xs text-subtle truncate hover:text-muted-foreground"
                >
                    Last job: {lastPrint.print_name}
                    {lastPrint.cost && ` · ${money.format(lastPrint.cost.total_cost)}`} · {timeAgo(lastPrint.started_at)}
                </button>
            )}
        </div>
    );
};

// The tray widget: what in Epoch needs you, whether the history is up to date, and a
// quick cost for a file you just downloaded. Uses the same API as the rest of the app.
const Widget: React.FC = () => {
    const { isAuthenticated, isLoading } = useAuth();
    const [data, setData] = useState<WidgetData | null>(null);
    const [error, setError] = useState('');
    const [syncState, setSyncState] = useState<SyncState>({ running: false, failed: [], quiet: false });
    const lastLoad = useRef(0);
    const lastAutoSync = useRef(0);
    const syncingRef = useRef(false);
    const live = usePrintersLive(data ? syncable(data.printers).map(p => p.id) : []);
    const printing = data ? syncable(data.printers).filter(p => ACTIVE_STATES.includes(live[p.id]?.state ?? '')) : [];

    const load = useCallback(async () => {
        lastLoad.current = Date.now();
        try {
            const [printers, spools, needing, latest, verdicts] = await Promise.all([
                api.getPrinters(),
                api.getSpools(),
                api.getPrintJobsPage(1, PRINTS_SHOWN, { outcome: 'SUCCESS', needs_spool: true }),
                api.getPrintJobsPage(1, 1),
                api.getPrintJobsPage(1, PRINTS_SHOWN, { needs_verdict: true }),
            ]);
            // Each printer is asked what's loaded; one that's off can't report problems
            const filament = await Promise.all(printers.map(async printer => {
                const base = { printerId: printer.id, printerName: printer.name };
                try {
                    return { ...base, ...(await api.getPrinterSlots(printer.id)) };
                } catch {
                    return { ...base, connected: false, slots: [] };
                }
            }));
            const loaded = {
                printers, spools, filament,
                needingSpool: needing.results,
                needingSpoolCount: needing.count,
                lastPrint: latest.results[0] ?? null,
                needingVerdict: verdicts.results,
            };
            setData(loaded);
            setError('');
            return loaded;
        } catch {
            setError("Couldn't load Epoch's data.");
            return null;
        }
    }, []);

    const sync = useCallback(async (printers: Printer[], quiet = false) => {
        if (syncingRef.current || !printers.length) return;
        syncingRef.current = true;
        setSyncState(state => ({ ...state, running: true, quiet }));
        const unreachable: string[] = [];
        // One at a time: each sync reads files from its printer
        for (const printer of printers) {
            try {
                await api.syncPrinterHistory(printer.id);
            } catch {
                unreachable.push(printer.name);
            }
        }
        syncingRef.current = false;
        setSyncState({ running: false, failed: unreachable, quiet });
        await load();
    }, [load]);

    const open = useCallback(async () => {
        const loaded = await load();
        if (!loaded || Date.now() - lastAutoSync.current < AUTO_SYNC_AFTER_MS) return;
        const stale = syncable(loaded.printers).filter(isStale);
        if (stale.length) {
            lastAutoSync.current = Date.now();
            sync(stale, true);
        }
    }, [load, sync]);

    useEffect(() => {
        if (!isAuthenticated) return;
        // Loads on opening; state is only set once the requests come back
        // eslint-disable-next-line react-hooks/set-state-in-effect
        open();
        // The widget is hidden, not closed, between uses: reload when it comes back, never while hidden
        const onShow = () => {
            if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > RELOAD_GAP_MS) open();
        };
        window.addEventListener('focus', onShow);
        document.addEventListener('visibilitychange', onShow);
        return () => {
            window.removeEventListener('focus', onShow);
            document.removeEventListener('visibilitychange', onShow);
        };
    }, [isAuthenticated, open]);

    return (
        <div className="h-dvh flex flex-col bg-background text-foreground select-none">
            <header className="shrink-0 h-12 px-3 flex items-center gap-2 material border-b border-border">
                <AppIcon size={22} />
                <span className="text-[15px] font-semibold flex-1">Epoch</span>
                <button
                    onClick={() => openInApp()}
                    title="Open Epoch"
                    aria-label="Open Epoch"
                    className="p-1.5 rounded-md text-muted-foreground hover:bg-fill hover:text-foreground"
                >
                    <AppWindow size={16} strokeWidth={1.75} />
                </button>
            </header>

            {isLoading || (isAuthenticated && !data && !error) ? (
                <div className="flex-1 flex items-center justify-center">
                    <Loader2 className="animate-spin text-subtle" size={24} />
                </div>
            ) : !isAuthenticated ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 px-8 text-center">
                    <AppIcon size={48} />
                    <p className="text-sm text-muted-foreground">Sign in to Epoch to see what needs you here.</p>
                    <button
                        onClick={() => openInApp()}
                        className="px-4 py-1.5 rounded-full bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                    >
                        Open Epoch to sign in
                    </button>
                </div>
            ) : (
                <main className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:thin] px-3 py-3 space-y-4">
                    {error && <p className="px-1 text-xs font-medium text-destructive">{error}</p>}
                    {data && (
                        <>
                            {syncable(data.printers).length > 0 && (
                                <SyncBar data={data} sync={syncState} onSync={() => sync(syncable(data.printers))} />
                            )}
                            {data.printers.length === 0 && (
                                <p className="px-1 text-sm text-subtle">Add a printer in Epoch's settings to import its prints.</p>
                            )}
                            {printing.length > 0 && (
                                <Section title="Now Printing">
                                    <div className="space-y-2">
                                        {printing.map(printer => (
                                            <NowPrinting key={printer.id} printer={printer} live={live[printer.id]} showPrinterName={data.printers.length > 1} />
                                        ))}
                                    </div>
                                </Section>
                            )}
                            <Section title="Needs Attention">
                                <Attention
                                    needingSpool={data.needingSpool}
                                    needingSpoolCount={data.needingSpoolCount}
                                    spools={data.spools}
                                    filament={data.filament}
                                    needingVerdict={data.needingVerdict}
                                    onChanged={load}
                                />
                            </Section>
                            <Section title="Estimate a Print">
                                <EstimateDrop printer={data.printers[0] ?? null} />
                            </Section>
                        </>
                    )}
                </main>
            )}
        </div>
    );
};

export default Widget;
