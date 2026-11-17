import React, { useState } from 'react';
import { api } from '../api/endpoints';
import type { Module } from '../api/endpoints';
import { setModules, useModules } from '@/lib/modules';
import { cn } from '@/lib/utils';
import type { Printer } from '../api/endpoints';
import SlicingSettings from '../modules/slicing/SlicingSettings';

const Switch: React.FC<{ on: boolean; label: string; disabled: boolean; onChange: (on: boolean) => void }> = ({ on, label, disabled, onChange }) => (
    <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn('relative shrink-0 w-10 h-6 rounded-full transition-colors disabled:opacity-60', on ? 'bg-primary' : 'bg-fill-strong')}
    >
        <span className={cn('absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform', on && 'translate-x-4')} />
    </button>
);

// A module's own settings, shown under its switch while it's on
const MODULE_SETTINGS: Record<string, React.FC<{ printers: Printer[] }>> = {
    slicing: SlicingSettings,
};

// Settings → Modules (admins only): the optional parts of Epoch, each switched on or off for
// everyone. Switching one off hides it and keeps its data.
const ModuleSettings: React.FC<{ printers: Printer[] }> = ({ printers }) => {
    const { modules, failed } = useModules();
    const [saving, setSaving] = useState<string | null>(null);
    const [error, setError] = useState('');

    const toggle = async (module: Module, enabled: boolean) => {
        setSaving(module.id);
        setError('');
        try {
            setModules(await api.setModule(module.id, enabled));
        } catch {
            setError(`Couldn't switch ${module.name} ${enabled ? 'on' : 'off'}. Try again in a moment.`);
        } finally {
            setSaving(null);
        }
    };

    if (!modules && !failed) return null;

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-xl font-semibold text-foreground">Modules</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Optional parts of Epoch. Switching one off hides it for everyone and keeps its data.</p>
            </div>
            {modules && <div className="bg-card rounded-2xl shadow-card divide-y divide-border max-w-2xl">
                {modules.map(m => {
                    const Extra = MODULE_SETTINGS[m.id];
                    return (
                        <div key={m.id}>
                            <div className="flex items-center justify-between gap-4 px-5 py-3">
                                <div className="min-w-0">
                                    <div className="font-medium text-sm text-foreground">{m.name}</div>
                                    <div className="text-xs text-muted-foreground mt-0.5">{m.description}</div>
                                </div>
                                <Switch on={m.enabled} label={m.name} disabled={saving === m.id} onChange={on => toggle(m, on)} />
                            </div>
                            {m.enabled && Extra && <Extra printers={printers} />}
                        </div>
                    );
                })}
            </div>}
            {!modules && <p className="text-sm text-destructive">Couldn't load the modules. Try again in a moment.</p>}
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    );
};

export default ModuleSettings;
