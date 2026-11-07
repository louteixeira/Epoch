import { api } from '../api/endpoints';
import type { PrintJobFilters } from '../api/endpoints';
import { usePagedList } from './usePagedList';

/**
 * One page of print jobs, newest first. Waits for a page size, and loads again
 * when the size or the filters change.
 */
export function usePagedPrintJobs(pageSize: number | null, outcome?: PrintJobFilters['outcome'], needsSpool = false) {
    const { items, ...list } = usePagedList(
        pageSize,
        (page, size) => api.getPrintJobsPage(page, size, { outcome, needs_spool: needsSpool }),
        `${outcome} ${needsSpool}`,
    );
    return { jobs: items, ...list };
}
