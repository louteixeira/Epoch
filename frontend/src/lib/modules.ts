import { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { Module } from '../api/endpoints';

// Which optional modules are on (backend/modules), shared by the page. Asked when the page
// loads and again whenever its window comes back into focus, so the tray widget and other
// users' windows pick up a switch, and a failed request is retried. Settings → Modules
// updates it in place when an admin switches one. null until the first answer; a failure
// keeps the last list.
let modules: Module[] | null = null;
let failed = false;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const setModules = (list: Module[]) => {
    modules = list;
    failed = false;
    listeners.forEach(listener => listener());
};

const ask = () => (asking ??= api.getModules()
    .then(setModules)
    .catch(() => {
        failed = true;
        listeners.forEach(listener => listener());
    })
    .finally(() => {
        asking = null;
    }));

// Every module, for Settings: null while unknown; failed when the last ask didn't answer
export const useModules = () => {
    const [, rerender] = useState(0);
    useEffect(() => {
        const update = () => rerender(n => n + 1);
        listeners.add(update);
        if (!modules) ask();
        window.addEventListener('focus', ask);
        return () => {
            listeners.delete(update);
            window.removeEventListener('focus', ask);
        };
    }, []);
    return { modules, failed };
};

// Whether a module is on; false until known, so its UI never flashes in and out
export const useModule = (id: string) => !!useModules().modules?.some(m => m.id === id && m.enabled);
