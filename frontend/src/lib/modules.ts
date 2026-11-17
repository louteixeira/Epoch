import { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { Module } from '../api/endpoints';

// Which optional modules are on (backend/modules), asked once per page load and shared.
// Settings → Modules updates it in place when an admin switches one.
let modules: Promise<Module[]> | null = null;
const listeners = new Set<(list: Module[]) => void>();

export const loadModules = () => (modules ??= api.getModules().catch(() => {
    modules = null;
    return [];
}));

export const setModules = (list: Module[]) => {
    modules = Promise.resolve(list);
    listeners.forEach(listener => listener(list));
};

// Every module, for Settings; empty until loaded
export const useModules = () => {
    const [list, setList] = useState<Module[]>([]);
    useEffect(() => {
        let cancelled = false;
        loadModules().then(found => !cancelled && setList(found));
        listeners.add(setList);
        return () => {
            cancelled = true;
            listeners.delete(setList);
        };
    }, []);
    return list;
};

// Whether a module is on; false until known, so its UI never flashes in and out
export const useModule = (id: string) => useModules().some(m => m.id === id && m.enabled);
