import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Scale, Layers, X, ChevronRight } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Print, PrintJob } from '../api/endpoints';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { formatDuration } from '@/lib/estimates';
import { jobStatus } from '@/lib/jobStatus';
import { formatEuros } from '@/lib/utils';
import { CloseButton } from './SheetHeader';
import StatTile from './StatTile';
import CostSummary from './CostSummary';
import EditableTitle from './EditableTitle';
import ConfirmationModal from './ConfirmationModal';
import { JobDetails, SHEET_CLASS } from './CreationDetailsModal';
import { Section } from './InsetList';

interface PrintDetailsModalProps {
    isOpen: boolean;
    onClose: () => void;
    print: Print | null;
    // The print as it is now, or null once it's ungrouped
    onChange: (print: Print | null) => void;
}

const longDate = (date: string) => new Date(date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

// When a print was made: one day, or the first and last day of its jobs
const dateRange = (print: Print) => {
    if (!print.first_started_at || !print.last_started_at) return '';
    const first = longDate(print.first_started_at);
    const last = longDate(print.last_started_at);
    return first === last ? first : `${first} – ${last}`;
};

const PrintDetailsModal: React.FC<PrintDetailsModalProps> = ({ isOpen, onClose, print, onChange }) => {
    const [jobs, setJobs] = useState<PrintJob[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [confirmUngroup, setConfirmUngroup] = useState(false);
    // A job opened from the list, shown in place of the print until going back
    const [openJob, setOpenJob] = useState<PrintJob | null>(null);

    const printId = print?.id;
    const loadJobs = useCallback(() => {
        if (!printId) return;
        setError('');
        api.getJobsOfPrint(printId).then(setJobs).catch(err => {
            console.error("Failed to load the print's jobs", err);
            setError("Couldn't load the jobs of this print.");
        });
    }, [printId]);

    const jobCount = print?.job_count;
    useEffect(() => {
        if (isOpen) loadJobs();
    }, [isOpen, loadJobs, jobCount]);

    useEffect(() => {
        if (!isOpen) {
            setJobs(null);
            setOpenJob(null);
        }
    }, [isOpen]);

    if (!print) return null;

    const handleRename = async (name: string) => {
        onChange(await api.renamePrint(print.id, name));
    };

    const handleRemove = async (job: PrintJob) => {
        setBusy(true);
        setError('');
        try {
            const remaining = await api.removeJobsFromPrint(print.id, [job.id]);
            onChange(remaining);
            if (!remaining) onClose();
        } catch (err) {
            console.error("Failed to take the job out of the print", err);
            setError("Couldn't take the job out. Try again.");
        } finally {
            setBusy(false);
        }
    };

    const handleUngroup = async () => {
        setBusy(true);
        setError('');
        try {
            await api.ungroupPrint(print.id);
            setConfirmUngroup(false);
            onChange(null);
            onClose();
        } catch (err) {
            console.error("Failed to ungroup the print", err);
            setError("Couldn't ungroup the print. Try again.");
        } finally {
            setBusy(false);
        }
    };

    // A change made in a job's sheet: its spools, its name, or taking it out of this print
    const handleJobUpdate = async (job: PrintJob) => {
        setOpenJob(job);
        const fresh = await api.getPrint(print.id);
        onChange(fresh);
        if (!fresh) return onClose();
        loadJobs();
    };

    const failedJobs = print.job_count - print.successful_jobs;

    return (
        <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <DialogContent showCloseButton={false} className={SHEET_CLASS}>
                {openJob ? (
                    <JobDetails
                        key={openJob.id}
                        job={openJob}
                        onClose={onClose}
                        onUpdate={handleJobUpdate}
                        back={{ label: print.name, onBack: () => setOpenJob(null) }}
                    />
                ) : (
                    <>
                        <DialogTitle className="sr-only">{print.name}</DialogTitle>
                        <CloseButton onClick={onClose} className="absolute top-4 right-4 z-20" />

                        <div className="flex flex-col md:flex-row min-h-0 overflow-y-auto">
                            {/* Preview */}
                            <div className="md:w-[42%] shrink-0 bg-fill p-8 flex flex-col items-center justify-center gap-6 min-h-[260px]">
                                <div className="w-full max-w-64 aspect-square flex items-center justify-center text-8xl font-semibold text-subtle">
                                    {print.thumbnail ? <img src={print.thumbnail} alt="" className="w-full h-full object-contain" /> : print.name[0]?.toUpperCase()}
                                </div>
                                <div className="px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium text-sm bg-primary/10 text-primary">
                                    <Layers size={16} />
                                    {print.job_count} {print.job_count === 1 ? 'Job' : 'Jobs'}
                                </div>
                            </div>

                            {/* Details */}
                            <div className="flex-1 min-w-0 p-6 md:p-8 space-y-6">
                                <div className="pr-8">
                                    <EditableTitle key={`${print.id} ${isOpen}`} title={print.name} label="Print name" onRename={handleRename} />
                                    <p className="text-muted-foreground mt-1 text-sm">{dateRange(print)}</p>
                                </div>

                                {/* Totals over every job, the failed ones too */}
                                <div className="space-y-3">
                                    <CostSummary
                                        cost={print.cost}
                                        note={failedJobs > 0 && `Includes ${failedJobs} failed or cancelled ${failedJobs === 1 ? 'attempt' : 'attempts'}.`}
                                    />
                                    <div className="grid grid-cols-2 gap-3">
                                        <StatTile icon={Clock} label="Print Time">{formatDuration(print.print_time_seconds)}</StatTile>
                                        <StatTile icon={Scale} label="Material">{print.material_used_g}g</StatTile>
                                    </div>
                                </div>

                                <Section title="Jobs">
                                    {jobs === null ? (
                                        <div className="px-4 py-6 text-center text-sm text-muted-foreground">Loading jobs…</div>
                                    ) : jobs.map(job => {
                                        const status = jobStatus(job);
                                        const StatusIcon = status.icon;
                                        return (
                                            <div key={job.id} className="flex items-center text-sm first:rounded-t-xl last:rounded-b-xl overflow-hidden">
                                                {/* Opens the job's own sheet */}
                                                <button
                                                    type="button"
                                                    onClick={() => setOpenJob(job)}
                                                    className="group flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-2.5 text-left hover:bg-fill-strong"
                                                >
                                                    <div className="w-10 h-10 rounded-lg bg-card shrink-0 flex items-center justify-center text-subtle font-semibold overflow-hidden">
                                                        {job.thumbnail ? <img src={job.thumbnail} alt="" className="w-full h-full object-contain p-0.5" /> : job.print_name?.[0]}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="flex items-center gap-2 min-w-0">
                                                            <span className="font-medium text-foreground truncate">{job.print_name || 'Untitled Print'}</span>
                                                            {/* Filament without a spool: open the job to assign one */}
                                                            {job.needs_spool && (
                                                                <span className="shrink-0 px-1.5 py-px rounded-full bg-warning/10 text-warning text-[11px] font-semibold">
                                                                    Needs spool
                                                                </span>
                                                            )}
                                                        </p>
                                                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                                                            <StatusIcon size={12} className={status.color} aria-label={status.label} />
                                                            {new Date(job.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                                            <span className="text-subtle">·</span>
                                                            {formatDuration(job.duration_seconds)}
                                                            <span className="text-subtle">·</span>
                                                            {job.material_used_g || 0}g
                                                        </p>
                                                    </div>
                                                    <span className="font-semibold text-foreground tabular-nums shrink-0">{formatEuros(job.cost?.total_cost ?? 0)}</span>
                                                    <ChevronRight size={16} className="shrink-0 text-subtle group-hover:text-muted-foreground" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    onClick={() => handleRemove(job)}
                                                    className="mr-3 p-1 text-subtle hover:text-destructive rounded-full hover:bg-destructive/10 disabled:opacity-50 shrink-0"
                                                    title="Take out of this print"
                                                    aria-label={`Take ${job.print_name} out of this print`}
                                                >
                                                    <X size={15} />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </Section>
                                {error && <p className="-mt-4 px-4 text-xs font-medium text-destructive">{error}</p>}

                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmUngroup(true)}
                                    className="w-full h-11 rounded-xl bg-fill hover:bg-fill-strong text-destructive font-medium text-[15px] disabled:opacity-50"
                                >
                                    Ungroup Print
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </DialogContent>

            <ConfirmationModal
                isOpen={confirmUngroup}
                onClose={() => setConfirmUngroup(false)}
                onConfirm={handleUngroup}
                title="Ungroup this print?"
                message={`Its ${print.job_count} ${print.job_count === 1 ? 'job stays' : 'jobs stay'} in your history, each on its own.`}
                confirmLabel="Ungroup"
                icon={Layers}
                loading={busy}
            />
        </Dialog>
    );
};

export default PrintDetailsModal;
