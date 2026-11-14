import React, { useState } from 'react';
import { api, THUMBS_DOWN, THUMBS_UP } from '../api/endpoints';
import type { PrintJob } from '../api/endpoints';
import VerdictButtons from '../components/VerdictButtons';
import { appLink } from '@/lib/links';
import { openInApp } from '@/lib/shell';
import { timeAgo } from '@/lib/utils';

interface Props {
    job: PrintJob;
    // After the verdict is saved: reload, which drops this row
    onChanged: () => void;
}

// "How did it go?" for a print the printer called done. 👍 saves at once; 👎 asks
// what went wrong first, which can be left empty, since a print that came out
// wrong counts as a failure and the note is what helps fix it.
const VerdictRow: React.FC<Props> = ({ job, onChanged }) => {
    const [rating, setRating] = useState<number | null>(null);
    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const save = async (verdict: number, notes?: string) => {
        setSaving(true);
        setError('');
        try {
            await api.updatePrintJob(job.id, notes ? { rating: verdict, notes } : { rating: verdict });
            onChanged();
        } catch (err) {
            console.error(err);
            setError("Couldn't save that. Try again.");
        } finally {
            setSaving(false);
        }
    };

    const choose = (verdict: number) => {
        setRating(verdict);
        if (verdict === THUMBS_UP) save(verdict);
    };

    return (
        <div className="px-3 py-2.5 space-y-2">
            <div className="flex items-center gap-3">
                <button
                    onClick={() => openInApp(appLink('creations'))}
                    className="w-10 h-10 shrink-0 rounded-lg bg-fill overflow-hidden flex items-center justify-center text-sm font-semibold text-subtle"
                    aria-label={`Open ${job.print_name} in Epoch`}
                >
                    {job.thumbnail ? <img src={job.thumbnail} alt="" className="w-full h-full object-contain p-0.5" /> : job.print_name[0]}
                </button>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{job.print_name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                        How did it go? · {timeAgo(job.ended_at ?? job.started_at)}
                    </p>
                </div>
                <VerdictButtons value={rating} onChange={choose} disabled={saving} />
            </div>
            {rating === THUMBS_DOWN && (
                <form
                    onSubmit={e => { e.preventDefault(); save(THUMBS_DOWN, note.trim()); }}
                    className="flex items-end gap-2 pl-[3.25rem]"
                >
                    {/* Wraps, so what's typed stays in view; Enter saves, Shift+Enter starts a new line */}
                    <textarea
                        autoFocus
                        rows={3}
                        value={note}
                        onChange={e => setNote(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                e.currentTarget.form?.requestSubmit();
                            }
                        }}
                        placeholder="What went wrong? (optional)"
                        aria-label="What went wrong"
                        className="field flex-1 min-w-0 py-1 text-xs resize-none"
                    />
                    <button
                        type="submit"
                        disabled={saving}
                        className="shrink-0 px-3 h-7 rounded-full bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
                    >
                        Save
                    </button>
                </form>
            )}
            {error && <p className="pl-[3.25rem] text-xs font-medium text-destructive">{error}</p>}
        </div>
    );
};

export default VerdictRow;
