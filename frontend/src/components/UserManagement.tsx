import React, { useEffect, useState } from 'react';
import { Plus, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { authApi } from '../api/auth';
import type { User } from '../api/auth';

type ApiErrors = { detail?: string; username?: string[]; email?: string[]; password?: string[] };

const emptyForm = { username: '', email: '', password: '' };

const labelClass = "block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1";
const inputClass = "w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all";

const UserManagement: React.FC = () => {
    const [users, setUsers] = useState<User[]>([]);
    const [isAdding, setIsAdding] = useState(false);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const loadUsers = async () => {
        try {
            setUsers(await authApi.listUsers());
        } catch (err) {
            console.error("Failed to load users", err);
        }
    };

    useEffect(() => {
        loadUsers();
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setSuccess('');
        setSaving(true);
        try {
            const created = await authApi.createUser(form);
            setSuccess(`Added ${created.username}. They can sign in now.`);
            setForm(emptyForm);
            setIsAdding(false);
            await loadUsers();
        } catch (err) {
            const data = (err as { response?: { data?: ApiErrors } }).response?.data;
            setError(
                data?.detail ||
                data?.username?.[0] ||
                data?.email?.[0] ||
                data?.password?.join(' ') ||
                'Failed to add user.'
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center">
                <div>
                    <h2 className="text-xl font-bold text-gray-900">Users</h2>
                    <p className="text-sm text-gray-500 mt-0.5">Everyone with an account can see and edit all printers, spools and prints.</p>
                </div>
                {!isAdding && (
                    <button
                        onClick={() => { setIsAdding(true); setSuccess(''); }}
                        className="bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-xl transition-all shadow-md active:scale-98 flex items-center gap-2 cursor-pointer text-sm"
                    >
                        <Plus size={16} /> Add User
                    </button>
                )}
            </div>

            {success && (
                <div className="p-3 rounded-xl border flex items-start gap-2.5 bg-emerald-50 border-emerald-100 text-emerald-800 text-sm max-w-2xl">
                    <CheckCircle2 size={16} className="mt-0.5 text-emerald-600 flex-shrink-0" />
                    <span>{success}</span>
                </div>
            )}

            {isAdding && (
                <form onSubmit={handleSubmit} className="bg-white rounded-2xl p-6 border border-gray-200 shadow-lg space-y-4 max-w-2xl">
                    <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">Add New User</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className={labelClass}>Username</label>
                            <input
                                type="text"
                                required
                                autoComplete="off"
                                value={form.username}
                                onChange={e => setForm(prev => ({ ...prev, username: e.target.value }))}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className={labelClass}>Email (optional)</label>
                            <input
                                type="email"
                                autoComplete="off"
                                value={form.email}
                                onChange={e => setForm(prev => ({ ...prev, email: e.target.value }))}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className={labelClass}>Password</label>
                            <input
                                type="password"
                                required
                                autoComplete="new-password"
                                value={form.password}
                                onChange={e => setForm(prev => ({ ...prev, password: e.target.value }))}
                                className={inputClass}
                            />
                        </div>
                    </div>

                    {error && (
                        <p className="text-xs text-red-500 font-semibold">{error}</p>
                    )}

                    <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                        <button
                            type="button"
                            onClick={() => { setIsAdding(false); setError(''); setForm(emptyForm); }}
                            className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-xl transition-all cursor-pointer text-sm"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-xl transition-all shadow-md cursor-pointer text-sm disabled:opacity-50"
                        >
                            {saving ? 'Saving...' : 'Save User'}
                        </button>
                    </div>
                </form>
            )}

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-100 max-w-2xl">
                {users.map(u => (
                    <div key={u.id} className="flex items-center justify-between px-5 py-3">
                        <div>
                            <span className="font-bold text-sm text-gray-900">{u.username}</span>
                            {u.email && <span className="text-xs text-gray-400 ml-2">{u.email}</span>}
                        </div>
                        {u.is_staff && (
                            <span className="flex items-center gap-1 text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-lg">
                                <ShieldCheck size={12} /> Admin
                            </span>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

export default UserManagement;
