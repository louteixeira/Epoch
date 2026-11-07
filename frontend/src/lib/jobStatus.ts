import { AlertCircle, CheckCircle, Clock, XCircle } from 'lucide-react';
import type { PrintJob } from '../api/endpoints';

// How each outcome of a print job is shown
export const JOB_STATUS = {
    success: { icon: CheckCircle, color: 'text-success', bg: 'bg-success/10', label: 'Success' },
    failed: { icon: XCircle, color: 'text-destructive', bg: 'bg-destructive/10', label: 'Failed' },
    cancelled: { icon: AlertCircle, color: 'text-warning', bg: 'bg-warning/10', label: 'Cancelled' },
    printing: { icon: Clock, color: 'text-primary', bg: 'bg-primary/10', label: 'Printing' },
} as const;

export const jobStatus = (job: PrintJob) => JOB_STATUS[job.status] || JOB_STATUS.success;

// What a job is called, or a stand-in for one without a name
export const jobTitle = (job: PrintJob) => job.print_name || 'Untitled Job';
