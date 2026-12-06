import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronRight, Clock, Coins, FileBox, Loader2, Scale, Upload } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Estimate, Printer, UploadRules } from '../api/endpoints';
import StatTile from '../components/StatTile';
import EstimateSourceBadge from '../components/EstimateSourceBadge';
import { errorMessage, formatDuration, trimGcode, uploadProblem } from '@/lib/estimates';
import { appLink } from '@/lib/links';
import { inApp, latestDownload, openInApp, readDownload } from '@/lib/shell';
import type { Download } from '@/lib/shell';
import { cn, timeAgo } from '@/lib/utils';
import Money from '@/components/Money';

const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

interface Props {
    printer: Printer | null;
}

// The cost of a model or sliced file, the same estimate To Print makes. In the app
// it offers the newest one in Downloads, since a popup by the tray can't take a drag.
const EstimateDrop: React.FC<Props> = ({ printer }) => {
    const [rules, setRules] = useState<UploadRules | null>(null);
    const [download, setDownload] = useState<Download | null>(null);
    const [estimate, setEstimate] = useState<Estimate | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const [dragging, setDragging] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        // Uploads still work without the rules; the server checks every file anyway
        api.getUploadRules().then(setRules).catch(console.error);
    }, []);

    useEffect(() => {
        if (!rules) return;
        // Looked up again each time the widget is opened, as a new file may have arrived
        const lookUp = () => latestDownload(rules.extensions).then(setDownload).catch(console.error);
        lookUp();
        window.addEventListener('focus', lookUp);
        return () => window.removeEventListener('focus', lookUp);
    }, [rules]);

    const handleFile = async (file: File) => {
        setError('');
        const upload = trimGcode(file, rules);
        const problem = uploadProblem(upload, rules);
        if (problem) {
            setError(problem);
            return;
        }
        setProgress(0);
        try {
            setEstimate(await api.createEstimate(upload, file.name, printer?.id ?? null, setProgress));
        } catch (err) {
            setError(errorMessage(err, 'Upload failed. Check the file and try again.'));
        } finally {
            setProgress(null);
        }
    };

    const estimateDownload = async () => {
        if (!download || !rules) return;
        setError('');
        try {
            await handleFile(await readDownload(download, rules.extensions));
        } catch (err) {
            console.error(err);
            setError(`Couldn't read ${download.name}.`);
        }
    };

    const uploading = progress !== null;
    const usage = estimate?.total;
    const status = progress === null ? null : progress < 100 ? `Uploading… ${progress}%` : 'Working out the cost…';

    return (
        <div className="space-y-2">
            {download && (
                <div className="flex items-center gap-3 p-3 bg-card rounded-xl shadow-card">
                    <div className="w-9 h-9 shrink-0 rounded-lg bg-fill text-muted-foreground flex items-center justify-center">
                        <FileBox size={18} strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate" title={download.name}>{download.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                            Downloaded {timeAgo(download.modified_ms)} · {formatSize(download.size)}
                        </p>
                    </div>
                    <button
                        onClick={estimateDownload}
                        disabled={uploading}
                        className="shrink-0 px-3 py-1 rounded-full bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50"
                    >
                        Estimate
                    </button>
                </div>
            )}

            <label
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const file = e.dataTransfer.files[0];
                    if (file && !uploading) handleFile(file);
                }}
                className={cn(
                    'flex items-center gap-3 rounded-xl border-2 border-dashed transition-colors',
                    inApp ? 'px-3 py-2' : 'p-3',
                    uploading ? 'cursor-wait' : 'cursor-pointer',
                    dragging ? 'border-primary bg-primary/10' : 'border-border bg-card hover:border-primary/40 hover:bg-primary/5',
                )}
            >
                <input
                    type="file"
                    accept={rules?.extensions.join(',')}
                    className="hidden"
                    disabled={uploading}
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) handleFile(file);
                    }}
                />
                <div className={cn('shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center', inApp ? 'w-7 h-7' : 'w-9 h-9')}>
                    {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                </div>
                <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                        {status ?? (inApp ? (download ? 'Choose another file…' : 'Choose a 3MF or G-code…') : 'Drop a 3MF or G-code')}
                    </p>
                    {!inApp && !status && (
                        <p className="text-xs text-muted-foreground truncate">
                            {printer ? `Or click to choose. Costed on ${printer.name}.` : 'Or click to choose.'}
                        </p>
                    )}
                </div>
            </label>

            {error && (
                <p className="flex items-start gap-1.5 px-1 text-xs font-medium text-destructive">
                    <AlertTriangle size={14} className="shrink-0" />
                    {error}
                </p>
            )}

            {estimate && usage && (
                <div className="bg-card rounded-xl shadow-card p-3 space-y-3">
                    <div className="flex items-start gap-2">
                        <p className="flex-1 min-w-0 text-sm font-semibold text-foreground truncate">{estimate.original_name}</p>
                        <EstimateSourceBadge source={estimate.source} />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                        <StatTile label="Time" icon={Clock}>{formatDuration(usage.print_time_seconds)}</StatTile>
                        <StatTile label="Filament" icon={Scale}>{usage.grams}g</StatTile>
                        <StatTile label="Cost" icon={Coins}><Money amount={usage.cost.total_cost} /></StatTile>
                    </div>
                    {usage.shortages.map(s => (
                        <p key={s.spool} className="text-xs font-medium text-warning">
                            {s.spool_name} needs {s.needed_g}g but only has {Math.round(s.remaining_g)}g left.
                        </p>
                    ))}
                    <button
                        onClick={() => openInApp(appLink('to-print', estimate.id))}
                        className="flex items-center gap-0.5 text-sm font-medium text-primary hover:underline"
                    >
                        Open in To Print <ChevronRight size={15} />
                    </button>
                </div>
            )}
        </div>
    );
};

export default EstimateDrop;
