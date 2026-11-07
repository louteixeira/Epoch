import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from '../api/endpoints';

/**
 * One page of a list the server pages. Waits for a page size, and loads again
 * when the size or the filters change. `filters` names what fetchPage asks for,
 * so a change of it starts over at the first page.
 */
export function usePagedList<T>(
    pageSize: number | null,
    fetchPage: (page: number, pageSize: number) => Promise<Page<T>>,
    filters: string,
) {
    const [result, setResult] = useState<Page<T> | null>(null);
    const [loading, setLoading] = useState(false);
    // What the page on screen was loaded with
    const shown = useRef({ page: 1, pageSize: 0, filters: '' });
    const latestRequest = useRef(0);
    // The latest fetchPage, so a new function each render doesn't reload the list
    const fetchLatest = useRef(fetchPage);
    fetchLatest.current = fetchPage;

    const load = useCallback(async (page: number) => {
        if (!pageSize) return;
        const request = ++latestRequest.current;
        setLoading(true);
        try {
            const data = await fetchLatest.current(page, pageSize);
            // A slower, older request must not replace a newer page
            if (request !== latestRequest.current) return;
            shown.current = { page: data.page, pageSize, filters };
            setResult(data);
        } catch (error) {
            console.error("Failed to load the list", error);
        } finally {
            if (request === latestRequest.current) setLoading(false);
        }
    }, [pageSize, filters]);

    useEffect(() => {
        if (!pageSize) return;
        const { page, pageSize: shownSize, filters: shownFilters } = shown.current;
        // A new page size keeps the item at the top of the page in view; new filters start over
        const sameList = shownSize > 0 && shownFilters === filters;
        load(sameList ? Math.floor(((page - 1) * shownSize) / pageSize) + 1 : 1);
    }, [load, pageSize, filters]);

    return {
        items: result?.results ?? [],
        count: result?.count ?? 0,
        page: result?.page ?? 1,
        totalPages: result?.total_pages ?? 1,
        loaded: result !== null,
        loading,
        goToPage: load,
        reload: () => load(shown.current.page),
    };
}
