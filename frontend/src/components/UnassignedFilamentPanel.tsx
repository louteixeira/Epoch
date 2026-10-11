import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Spool, UnassignedFilament } from '../api/endpoints';
import { UNKNOWN_COLOR, filamentName } from '@/lib/utils';

interface GroupProps {
    group: UnassignedFilament;
    spools: Spool[];
    onAssigned: () => void;
}

// One filament as the G-code described it, with the prints that used it
const FilamentGroup: React.FC<GroupProps> = ({ group, spools, onAssigned }) => {
    const [expanded, setExpanded] = useState(false);
    const [unticked, setUnticked] = useState<Set<number>>(new Set());
    const [spoolId, setSpoolId] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const chosen = group.jobs.filter(job => !unticked.has(job.id));
    const name = filamentName(group.material, group.color) || 'Unknown filament';

    const toggle = (jobId: number) => {
        setUnticked(prev => {
            const next = new Set(prev);
            if (!next.delete(jobId)) next.add(jobId);
            return next;
        });
    };

    const apply = async () => {
        setSaving(true);
        setError('');
        try {
            await api.assignFilament({
                material: group.material,
                color: group.color,
                spool: Number(spoolId),
                job_ids: chosen.map(job => job.id),
            });
            setUnticked(new Set());
            onAssigned();
        } catch (err) {
            console.error("Failed to assign spool", err);
            setError("Failed to assign the spool.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
            <div className="flex flex-wrap items-center gap-3 p-3">
                <button
                    onClick={() => setExpanded(!expanded)}
                    aria-expanded={expanded}
                    className="flex items-center gap-3 flex-1 min-w-[200px] text-left cursor-pointer"
                >
                    {expanded ? <ChevronDown size={16} className="text-gray-400" /> : <ChevronRight size={16} className="text-gray-400" />}
                    <div
                        className="w-5 h-5 rounded-full shadow-inner border border-black/10 flex-shrink-0"
                        style={{ backgroundColor: group.color || UNKNOWN_COLOR }}
                    />
                    <div>
                        <span className="block font-bold text-sm text-gray-900 font-mono">{name}</span>
                        <span className="block text-xs text-gray-500">
                            {group.jobs.length} {group.jobs.length === 1 ? 'print' : 'prints'}, {group.grams.toLocaleString()} g
                        </span>
                    </div>
                </button>
                <select
                    value={spoolId}
                    onChange={e => setSpoolId(e.target.value)}
                    disabled={saving}
                    className="bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all"
                >
                    <option value="">Choose a spool...</option>
                    {spools.map(s => (
                        <option key={s.id} value={s.id}>{s.color_name} {s.material} ({s.brand})</option>
                    ))}
                </select>
                <button
                    onClick={apply}
                    disabled={saving || !spoolId || chosen.length === 0}
                    className="bg-slate-900 hover:bg-slate-800 text-white font-bold py-1.5 px-3 rounded-lg text-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                    {saving && <Loader2 size={12} className="animate-spin" />}
                    Assign to {chosen.length} {chosen.length === 1 ? 'print' : 'prints'}
                </button>
            </div>
            {error && <p className="px-3 pb-3 text-xs text-red-500 font-semibold">{error}</p>}

            {expanded && (
                <ul className="border-t border-gray-100 divide-y divide-gray-50 max-h-96 overflow-y-auto">
                    {group.jobs.map(job => (
                        <li key={job.id}>
                            <label className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer hover:bg-gray-50">
                                <input
                                    type="checkbox"
                                    checked={!unticked.has(job.id)}
                                    onChange={() => toggle(job.id)}
                                    className="accent-slate-900"
                                />
                                <div className="w-12 h-12 rounded-lg bg-gray-100 flex-shrink-0 overflow-hidden">
                                    {job.thumbnail && <img src={job.thumbnail} alt="" className="w-full h-full object-contain" />}
                                </div>
                                <span className="flex-1 truncate text-gray-800">{job.title}</span>
                                <span className="text-xs text-gray-400">{new Date(job.started_at).toLocaleDateString()}</span>
                                <span className="w-14 text-right text-xs font-semibold text-gray-600">{job.grams} g</span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

interface Props {
    groups: UnassignedFilament[];
    spools: Spool[];
    onAssigned: () => void;
}

const UnassignedFilamentPanel: React.FC<Props> = ({ groups, spools, onAssigned }) => {
    const printCount = new Set(groups.flatMap(group => group.jobs.map(job => job.id))).size;

    return (
        <div className="bg-amber-50/60 rounded-2xl p-5 border border-amber-100 space-y-4">
            <div className="flex items-start gap-3">
                <AlertTriangle size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                    <h2 className="font-bold text-gray-900">Unassigned filament</h2>
                    <p className="text-sm text-gray-600 mt-0.5">
                        {printCount} {printCount === 1 ? 'print has' : 'prints have'} filament that isn't linked to a spool,
                        so it's missing from their cost and from your spools' remaining weight.
                        Pick the spool each filament really was.
                    </p>
                </div>
            </div>
            <div className="space-y-2">
                {groups.map(group => (
                    <FilamentGroup
                        key={`${group.material} ${group.color}`}
                        group={group}
                        spools={spools}
                        onAssigned={onAssigned}
                    />
                ))}
            </div>
        </div>
    );
};

export default UnassignedFilamentPanel;
