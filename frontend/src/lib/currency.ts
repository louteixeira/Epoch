import { useEffect, useState } from 'react';
import { api } from '../api/endpoints';

// The currency every price and cost is in, one for the whole installation (Settings → General).
// Asked when the page loads and again when its window comes back into focus, so the tray widget
// and other users' windows pick up a change. Euros until the first answer, and after a failure.
let currency = 'EUR';
let known = false;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const setCurrency = (code: string) => {
    currency = code;
    known = true;
    listeners.forEach(listener => listener());
};

const ask = () => (asking ??= api.getSiteSettings()
    .then(settings => setCurrency(settings.currency))
    .catch(() => {})
    .finally(() => {
        asking = null;
    }));

// Every currency code this browser can name, for the picker
export const CURRENCIES: string[] = Intl.supportedValuesOf('currency');

// The currency's name in the reader's language: 'Euro', 'US Dollar'
export const currencyName = (code: string) => new Intl.DisplayNames(undefined, { type: 'currency' }).of(code) ?? code;

// Amounts written the way the reader's language writes them: '€2.40', '2,40 €', 'US$2.40'
export const useMoney = () => {
    const [, rerender] = useState(0);
    useEffect(() => {
        const update = () => rerender(n => n + 1);
        listeners.add(update);
        if (!known) ask();
        window.addEventListener('focus', ask);
        return () => {
            listeners.delete(update);
            window.removeEventListener('focus', ask);
        };
    }, []);
    const money = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    const whole = new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 });
    return {
        currency,
        // '€2.40'
        format: (amount: number) => money.format(amount),
        // '€3', for chart axes
        formatWhole: (amount: number) => whole.format(amount),
        // '€', for labels like 'Price (€)'
        symbol: money.formatToParts(0).find(part => part.type === 'currency')?.value ?? currency,
    };
};
