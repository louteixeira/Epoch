import React, { useState } from 'react';
import { api } from '../api/endpoints';
import { CURRENCIES, currencyName, setCurrency, useMoney } from '@/lib/currency';

// Settings → Currency (admins only): the currency every price and cost is in, for everyone.
// Changing it relabels the amounts already entered; it doesn't convert them.
const CurrencySettings: React.FC = () => {
    const { currency } = useMoney();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const choose = async (code: string) => {
        setSaving(true);
        setError('');
        try {
            setCurrency((await api.setSiteSettings({ currency: code })).currency);
        } catch {
            setError("Couldn't change the currency. Try again in a moment.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-xl font-semibold text-foreground">Currency</h2>
                <p className="text-sm text-muted-foreground mt-0.5">What spool prices, electricity rates and costs are in, for everyone. Changing it doesn't convert amounts already entered.</p>
            </div>
            <div className="bg-card rounded-2xl shadow-card max-w-2xl flex items-center justify-between gap-4 px-5 py-3">
                <label htmlFor="currency" className="font-medium text-sm text-foreground">Currency</label>
                <select
                    id="currency"
                    value={currency}
                    disabled={saving}
                    onChange={e => choose(e.target.value)}
                    className="field w-64 disabled:opacity-60"
                >
                    {CURRENCIES.map(code => <option key={code} value={code}>{currencyName(code)} ({code})</option>)}
                </select>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    );
};

export default CurrencySettings;
