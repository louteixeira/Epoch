import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJobFilters, PrintJobPage } from '../api/endpoints';

/**
 * One page of prints, newest first. Waits for a page size, and loads again
 * when the size or the filters change.
 */
export function usePagedPrintJobs(pageSize: number | null, outcome?: PrintJobFilters['outcome'], needsSpool = false) {
    const [result, setResult] = useState<PrintJobPage | null>(null);
    const [loading, setLoading] = useState(false);
    // What the page on screen was loaded with
    const shown = useRef({ page: 1, pageSize: 0, filters: '' });
    const latestRequest = useRef(0);

    const load = useCallback(async (page: number) => {
        if (!pageSize) return;
        const request = ++latestRequest.current;
        setLoading(true);
        try {
            const data = await api.getPrintJobsPage(page, pageSize, { outcome, needs_spool: needsSpool });
            // A slower, older request must not replace a newer page
            if (request !== latestRequest.current) return;
            shown.current = { page: data.page, pageSize, filters: `${outcome} ${needsSpool}` };
            setResult(data);
        } catch (error) {
            console.error("Failed to load prints", error);
        } finally {
            if (request === latestRequest.current) setLoading(false);
        }
    }, [pageSize, outcome, needsSpool]);

    useEffect(() => {
        if (!pageSize) return;
        const { page, pageSize: shownSize, filters } = shown.current;
        // A new page size keeps the print at the top of the page in view; new filters start over
        const sameList = shownSize > 0 && filters === `${outcome} ${needsSpool}`;
        load(sameList ? Math.floor(((page - 1) * shownSize) / pageSize) + 1 : 1);
    }, [load, pageSize, outcome, needsSpool]);

    return {
        jobs: result?.results ?? [],
        count: result?.count ?? 0,
        page: result?.page ?? 1,
        totalPages: result?.total_pages ?? 1,
        loaded: result !== null,
        loading,
        goToPage: load,
        reload: () => load(shown.current.page),
    };
}
