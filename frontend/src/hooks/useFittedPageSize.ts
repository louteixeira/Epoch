import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { PAGER_HEIGHT } from '../components/Pager';

const RESIZE_SETTLE_MS = 200;

// A page holds about this many screens of items: enough to browse, not so much that it's slow to load
const SCREENS_PER_PAGE = 3;

// How many items a page holds, and the height to keep for the list so that a
// short page still fills the screen and the pager stays at its foot
export interface PageFit {
    count: number;
    height: number;
}

/**
 * A page sized to the screen. `fit` says how many items go in a given height
 * of the list's element; it runs again when the scrolling area changes size,
 * or when `layout` says what's above the list has changed. Null until first
 * measured, which waits for `layout` to be known (not undefined).
 */
export function useFittedPageSize(
    list: RefObject<HTMLElement | null>,
    fit: (list: HTMLElement, height: number) => number,
    layout: unknown = null,
) {
    const [fitted, setFitted] = useState<PageFit | null>(null);

    useEffect(() => {
        const element = list.current;
        if (!element || layout === undefined) return;
        const scroller = element.closest('main') ?? document.documentElement;

        const measure = () => {
            const screen = scroller.clientHeight;
            const listTop = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
            const next = {
                count: Math.max(1, fit(element, SCREENS_PER_PAGE * screen - listTop - PAGER_HEIGHT)),
                height: Math.max(0, screen - listTop - PAGER_HEIGHT),
            };
            setFitted(current => (current?.count === next.count && current.height === next.height ? current : next));
        };

        measure();
        let timer = 0;
        const observer = new ResizeObserver(() => {
            window.clearTimeout(timer);
            timer = window.setTimeout(measure, RESIZE_SETTLE_MS);
        });
        observer.observe(scroller);
        return () => {
            observer.disconnect();
            window.clearTimeout(timer);
        };
    }, [list, fit, layout]);

    return fitted;
}
