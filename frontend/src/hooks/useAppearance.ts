import { useState } from 'react';

// Automatic follows the system; light and dark override it
export type Appearance = 'system' | 'light' | 'dark';

// Kept per browser: it's how this screen looks, not a setting of the account
const STORAGE_KEY = 'epoch-appearance';

export const readAppearance = (): Appearance => {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
        return 'system';
    }
};

// index.css picks its colours from data-theme, or from the system when there's none
export const applyAppearance = (appearance: Appearance) => {
    const root = document.documentElement;
    if (appearance === 'system') delete root.dataset.theme;
    else root.dataset.theme = appearance;
};

export function useAppearance() {
    const [appearance, setAppearance] = useState<Appearance>(readAppearance);

    const choose = (next: Appearance) => {
        setAppearance(next);
        applyAppearance(next);
        try {
            if (next === 'system') localStorage.removeItem(STORAGE_KEY);
            else localStorage.setItem(STORAGE_KEY, next);
        } catch {
            // Storage blocked: the choice still holds until the page is reloaded
        }
    };

    return [appearance, choose] as const;
}
