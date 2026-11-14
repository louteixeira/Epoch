import { AlertCircle, CheckCircle, Clock, ThumbsDown, XCircle } from 'lucide-react';
import type { PrintJob } from '../api/endpoints';

// How each outcome of a print job is shown
export const JOB_STATUS = {
    success: { icon: CheckCircle, color: 'text-success', bg: 'bg-success/10', label: 'Success' },
    failed: { icon: XCircle, color: 'text-destructive', bg: 'bg-destructive/10', label: 'Failed' },
    cancelled: { icon: AlertCircle, color: 'text-warning', bg: 'bg-warning/10', label: 'Cancelled' },
    printing: { icon: Clock, color: 'text-primary', bg: 'bg-primary/10', label: 'Printing' },
    // The printer finished it, but the user gave it a 👎: it counts as failed
    wrong: { icon: ThumbsDown, color: 'text-destructive', bg: 'bg-destructive/10', label: 'Came out wrong' },
} as const;

export const jobStatus = (job: PrintJob) =>
    job.status === 'success' && job.rating === 1 ? JOB_STATUS.wrong : JOB_STATUS[job.status] || JOB_STATUS.success;

// What a job is called, or a stand-in for one without a name
export const jobTitle = (job: PrintJob) => job.print_name || 'Untitled Job';
