import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { Printer, Spool } from '../api/endpoints';
import {
    Plus, Trash2, Wifi, RefreshCw,
    CheckCircle2, AlertTriangle, Save, Loader2, Disc, ChevronDown, ChevronRight
} from 'lucide-react';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import PrinterSlots from '../components/PrinterSlots';
import UserManagement from '../components/UserManagement';
import { useAuth } from '../context/AuthContext';

const SettingsPage: React.FC = () => {
    const { user } = useAuth();
    const [printers, setPrinters] = useState<Printer[]>([]);
    const [spools, setSpools] = useState<Spool[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // Discovery State
    const [isDiscovering, setIsDiscovering] = useState(false);
    const [discoveredPrinters, setDiscoveredPrinters] = useState<any[]>([]);
    const [showDiscovered, setShowDiscovered] = useState(false);
    const [hasScanned, setHasScanned] = useState(false);
    const [discoverError, setDiscoverError] = useState('');

    // Printer Form State
    const [isAdding, setIsAdding] = useState(false);
    const [addError, setAddError] = useState('');
    const [newPrinter, setNewPrinter] = useState({
        name: '',
        brand: '',
        model: '',
        moonraker_host: '',
        moonraker_port: 7125,
        mounted_spool: '',
        power_rating_watts: 150,
        electricity_cost_per_kwh: 0.25,
    });

    // Editing State (mapped by printer ID)
    const [editingConfigs, setEditingConfigs] = useState<Record<number, Partial<Printer>>>({});
    const [saveResults, setSaveResults] = useState<Record<number, { success: boolean; message: string }>>({});

    // Test & Sync states (mapped by printer ID)
    const [testingId, setTestingId] = useState<number | null>(null);
    const [testResults, setTestResults] = useState<Record<number, { success: boolean; message: string }>>({});

    const [syncingId, setSyncingId] = useState<number | null>(null);
    const [syncResults, setSyncResults] = useState<Record<number, { success: boolean; count?: number; message: string }>>({});

    // Delete Modal State
    const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    const loadData = async () => {
        try {
            const fetchedPrinters = await api.getPrinters();
            const fetchedSpools = await api.getSpools();
            setPrinters(fetchedPrinters);
            setSpools(fetchedSpools);

            // Populate initial edit configs
            const configs: Record<number, Partial<Printer>> = {};
            fetchedPrinters.forEach(p => {
                configs[p.id] = {
                    moonraker_host: p.moonraker_host || '',
                    moonraker_port: p.moonraker_port || 7125,
                    mounted_spool: p.mounted_spool || null,
                    power_rating_watts: p.power_rating_watts || 150,
                    electricity_cost_per_kwh: p.electricity_cost_per_kwh || 0.25,
                };
            });
            setEditingConfigs(configs);
        } catch (err) {
            console.error("Failed to load settings data", err);
            setError("Failed to load settings data. Make sure backend is running.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    // Expands the results panel straight away, then scans
    const handleDiscoverPrinters = async () => {
        setHasScanned(true);
        setShowDiscovered(true);
        setIsDiscovering(true);
        setDiscoverError('');
        try {
            const res = await api.discoverPrinters();
            setDiscoveredPrinters(res.printers || []);
        } catch (err) {
            console.error("Failed to discover printers", err);
            setDiscoverError("The scan failed. Check that the backend is running and try again.");
        } finally {
            setIsDiscovering(false);
        }
    };

    const handleCreatePrinter = async (e: React.FormEvent) => {
        e.preventDefault();
        setAddError('');
        try {
            const payload = {
                name: newPrinter.name,
                brand: newPrinter.brand || 'Generic',
                model: newPrinter.model || 'FDM Printer',
                moonraker_host: newPrinter.moonraker_host,
                moonraker_port: Number(newPrinter.moonraker_port),
                mounted_spool: newPrinter.mounted_spool ? Number(newPrinter.mounted_spool) : null,
                power_rating_watts: Number(newPrinter.power_rating_watts),
                electricity_cost_per_kwh: Number(newPrinter.electricity_cost_per_kwh),
            };

            await api.createPrinter(payload);
            setIsAdding(false);
            setNewPrinter({
                name: '',
                brand: '',
                model: '',
                moonraker_host: '',
                moonraker_port: 7125,
                mounted_spool: '',
                power_rating_watts: 150,
                electricity_cost_per_kwh: 0.25,
            });
            await loadData();
        } catch (err) {
            console.error("Failed to create printer", err);
            setAddError("Failed to add printer. Verify fields.");
        }
    };

    const handleSaveConfig = async (id: number) => {
        const config = editingConfigs[id];
        const original = printers.find(p => p.id === id);
        if (!config || !original) return;
        setSaveResults(prev => ({ ...prev, [id]: null as any }));

        try {
            const payload = {
                ...original,
                moonraker_host: config.moonraker_host || '',
                moonraker_port: Number(config.moonraker_port || 7125),
                mounted_spool: config.mounted_spool ? Number(config.mounted_spool) : null,
                power_rating_watts: Number(config.power_rating_watts || 150),
                electricity_cost_per_kwh: Number(config.electricity_cost_per_kwh || 0.25),
            };

            await api.updatePrinter(id, payload);
            await loadData();
            setSaveResults(prev => ({ ...prev, [id]: { success: true, message: "Updated successfully!" } }));
        } catch (err) {
            console.error("Failed to update printer config", err);
            setSaveResults(prev => ({ ...prev, [id]: { success: false, message: "Failed to update config." } }));
        }
    };

    const handleConfigChange = (id: number, field: keyof Printer, value: any) => {
        setEditingConfigs(prev => ({
            ...prev,
            [id]: {
                ...prev[id],
                [field]: value
            }
        }));
    };

    const handleTestConnection = async (id: number) => {
        setTestingId(id);
        setTestResults(prev => ({ ...prev, [id]: null as any }));
        try {
            const res = await api.testPrinterConnection(id);
            if (res.status === 'success') {
                setTestResults(prev => ({
                    ...prev,
                    [id]: { success: true, message: res.message }
                }));
            } else {
                setTestResults(prev => ({
                    ...prev,
                    [id]: { success: false, message: res.message }
                }));
            }
        } catch (err: any) {
            const errorMsg = err.response?.data?.message || err.message || "Connection failed";
            setTestResults(prev => ({
                ...prev,
                [id]: { success: false, message: errorMsg }
            }));
        } finally {
            setTestingId(null);
        }
    };

    const handleSyncHistory = async (id: number) => {
        setSyncingId(id);
        setSyncResults(prev => ({ ...prev, [id]: null as any }));
        try {
            const res = await api.syncPrinterHistory(id);
            if (res.status === 'success') {
                setSyncResults(prev => ({
                    ...prev,
                    [id]: { success: true, count: res.imported_count, message: res.message }
                }));
            } else {
                setSyncResults(prev => ({
                    ...prev,
                    [id]: { success: false, message: res.message }
                }));
            }
        } catch (err: any) {
            const errorMsg = err.response?.data?.message || err.message || "Failed to sync history";
            setSyncResults(prev => ({
                ...prev,
                [id]: { success: false, message: errorMsg }
            }));
        } finally {
            setSyncingId(null);
        }
    };

    const handleDeleteClick = (id: number) => {
        setDeleteTargetId(id);
        setDeleteError('');
        setIsDeleteModalOpen(true);
    };

    const handleDeleteConfirm = async () => {
        if (deleteTargetId === null) return;
        setDeleting(true);
        setDeleteError('');
        try {
            await api.deletePrinter(deleteTargetId);
            await loadData();
            setIsDeleteModalOpen(false);
        } catch (error) {
            console.error("Failed to delete printer", error);
            setDeleteError("Failed to delete printer.");
        } finally {
            setDeleting(false);
            if (!deleteError) setDeleteTargetId(null);
        }
    };

    if (loading) return <div className="p-12 text-center text-gray-400">Loading settings...</div>;
    if (error) return <div className="p-12 text-center text-red-500">{error}</div>;

    return (
        <div className="space-y-8 text-gray-800">
            {/* Header */}
            <div>
                <h1 className="text-3xl font-bold tracking-tight text-gray-900">Settings</h1>
                <p className="text-gray-500 mt-1">Configure your 3D printers, Moonraker network setups, and spool mounting.</p>
            </div>

            {/* Printers Section */}
            <div className="space-y-6">
                <div className="flex justify-between items-center">
                    <h2 className="text-xl font-bold text-gray-900">My 3D Printers</h2>
                    <div className="flex gap-2">
                        {!isAdding && (
                            // One split button: collapse toggle on the left, Discover on the right
                            <div className="flex rounded-xl overflow-hidden bg-white border border-gray-200 shadow-sm divide-x divide-gray-200 text-gray-700">
                                {hasScanned && (
                                    <button
                                        onClick={() => setShowDiscovered(!showDiscovered)}
                                        aria-expanded={showDiscovered}
                                        title={showDiscovered ? 'Collapse discovered printers' : 'Show discovered printers'}
                                        className="px-2.5 hover:bg-gray-50 transition-colors cursor-pointer"
                                    >
                                        {showDiscovered ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                    </button>
                                )}
                                <button
                                    onClick={handleDiscoverPrinters}
                                    disabled={isDiscovering}
                                    className="font-bold py-2 px-4 hover:bg-gray-50 transition-colors flex items-center gap-2 cursor-pointer text-sm disabled:opacity-70 disabled:cursor-not-allowed"
                                >
                                    {isDiscovering ? <Loader2 size={16} className="animate-spin" /> : <Wifi size={16} />}
                                    {isDiscovering ? 'Scanning...' : 'Discover'}
                                </button>
                            </div>
                        )}
                        {!isAdding && (
                            <button
                                onClick={() => setIsAdding(true)}
                                className="bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-xl transition-all shadow-md active:scale-98 flex items-center gap-2 cursor-pointer text-sm"
                            >
                                <Plus size={16} /> Add Printer
                            </button>
                        )}
                    </div>
                </div>

                {/* Discovered Printers List */}
                {showDiscovered && !isAdding && (
                    <div className="bg-gray-50 rounded-2xl p-6 border border-gray-200 shadow-sm space-y-4">
                        <div className="flex justify-between items-center border-b border-gray-200 pb-2">
                            <h3 className="font-bold text-gray-900">Discovered Printers</h3>
                        </div>
                        {discoverError ? (
                            <p className="text-red-600 text-sm">{discoverError}</p>
                        ) : discoveredPrinters.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {discoveredPrinters.map((dp, idx) => {
                                    const alreadyAdded = printers.some(
                                        p => p.moonraker_host === dp.host && Number(p.moonraker_port) === Number(dp.port)
                                    );
                                    return (
                                        <div key={idx} className={`bg-white rounded-xl p-4 border border-gray-100 flex items-center justify-between shadow-sm ${alreadyAdded ? 'opacity-60' : ''}`}>
                                            <div>
                                                <h4 className="font-bold text-gray-900">{dp.name}</h4>
                                                <p className="text-xs text-gray-500 font-mono mt-0.5">{dp.host}:{dp.port} ({dp.type})</p>
                                            </div>
                                            {alreadyAdded ? (
                                                <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                                                    <CheckCircle2 size={14} /> Already added
                                                </span>
                                            ) : (
                                                <button
                                                    onClick={() => {
                                                        setNewPrinter(prev => ({
                                                            ...prev,
                                                            name: dp.name,
                                                            moonraker_host: dp.host,
                                                            moonraker_port: dp.port
                                                        }));
                                                        setIsAdding(true);
                                                        setShowDiscovered(false);
                                                    }}
                                                    className="bg-slate-900 hover:bg-slate-800 text-white font-bold py-1.5 px-3 rounded-lg text-xs transition-colors cursor-pointer"
                                                >
                                                    Use This
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-gray-500 text-sm">
                                {isDiscovering
                                    ? 'Scanning your network...'
                                    : 'No printers found on the local network. Add one manually with its IP address.'}
                            </p>
                        )}
                    </div>
                )}

                {/* Add Printer Form */}
                {isAdding && (
                    <form onSubmit={handleCreatePrinter} className="bg-white rounded-2xl p-6 border border-gray-200 shadow-lg space-y-4 max-w-2xl">
                        <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">Add New Printer</h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Nickname</label>
                                <input
                                    type="text"
                                    required
                                    value={newPrinter.name}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, name: e.target.value }))}
                                    placeholder="e.g. Creality K1"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Manufacturer</label>
                                <input
                                    type="text"
                                    value={newPrinter.brand}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, brand: e.target.value }))}
                                    placeholder="e.g. Creality"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Model</label>
                                <input
                                    type="text"
                                    value={newPrinter.model}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, model: e.target.value }))}
                                    placeholder="e.g. K1 Max"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Moonraker IP/Host</label>
                                <input
                                    type="text"
                                    value={newPrinter.moonraker_host}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, moonraker_host: e.target.value }))}
                                    placeholder="e.g. 192.168.1.100"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Port</label>
                                <input
                                    type="number"
                                    value={newPrinter.moonraker_port}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, moonraker_port: Number(e.target.value) }))}
                                    placeholder="7125"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Average Power (Watts)</label>
                                <input
                                    type="number"
                                    required
                                    value={newPrinter.power_rating_watts}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, power_rating_watts: Number(e.target.value) }))}
                                    placeholder="e.g. 150"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Electricity Rate (€/kWh)</label>
                                <input
                                    type="number"
                                    step="0.0001"
                                    required
                                    value={newPrinter.electricity_cost_per_kwh}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, electricity_cost_per_kwh: Number(e.target.value) }))}
                                    placeholder="e.g. 0.25"
                                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                                />
                            </div>
                        </div>

                        <div className="pt-2">
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Initial Spool Mount</label>
                            <select
                                value={newPrinter.mounted_spool}
                                onChange={e => setNewPrinter(prev => ({ ...prev, mounted_spool: e.target.value }))}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all"
                            >
                                <option value="">-- No Spool Mounted --</option>
                                {spools.map(s => (
                                    <option key={s.id} value={s.id}>{s.color_name} - {s.material} ({s.brand})</option>
                                ))}
                            </select>
                        </div>

                        {addError && (
                            <p className="text-xs text-red-500 font-semibold">{addError}</p>
                        )}

                        <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                            <button
                                type="button"
                                onClick={() => setIsAdding(false)}
                                className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-xl transition-all cursor-pointer text-sm"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-xl transition-all shadow-md cursor-pointer text-sm"
                            >
                                Save Printer
                            </button>
                        </div>
                    </form>
                )}

                {/* Printers Grid */}
                <div className="grid grid-cols-1 gap-6">
                    {printers.length > 0 ? printers.map(printer => {
                        const config = editingConfigs[printer.id] || {};
                        const testRes = testResults[printer.id];
                        const syncRes = syncResults[printer.id];
                        const saveRes = saveResults[printer.id];
                        const activeSpool = spools.find(s => s.id === config.mounted_spool);

                        return (
                            <div key={printer.id} className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm flex flex-col xl:flex-row gap-6 relative group">
                                {/* Delete button */}
                                <button
                                    onClick={() => handleDeleteClick(printer.id)}
                                    className="absolute top-4 right-4 p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                                    title="Delete Printer"
                                >
                                    <Trash2 size={16} />
                                </button>

                                {/* Left: Info and Status */}
                                <div className="flex-1 space-y-4">
                                    <div>
                                        <h3 className="text-xl font-bold text-gray-900">{printer.name}</h3>
                                        <p className="text-sm text-gray-400 mt-0.5">{printer.brand} • {printer.model}</p>
                                    </div>

                                    {/* Mounted Spool Display */}
                                    <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex items-center gap-3">
                                        <Disc className="text-gray-400" size={20} />
                                        <div className="flex-1">
                                            <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider">Mounted Spool</span>
                                            {activeSpool ? (
                                                <div className="flex items-center gap-2 mt-1">
                                                    <div
                                                        className="w-3.5 h-3.5 rounded-full border border-black/5"
                                                        style={{ backgroundColor: activeSpool.color_hex }}
                                                    />
                                                    <span className="font-bold text-sm text-gray-900">
                                                        {activeSpool.color_name} {activeSpool.material}
                                                    </span>
                                                    <span className="text-xs text-gray-400">({activeSpool.brand})</span>
                                                </div>
                                            ) : (
                                                <span className="text-sm font-semibold text-gray-400 block mt-0.5">No filament mounted</span>
                                            )}
                                        </div>
                                    </div>

                                    <PrinterSlots printerId={printer.id} spools={spools} />

                                    {/* Action Center (Test / Sync status) */}
                                    <div className="space-y-2 text-sm">
                                        {/* Connection status result */}
                                        {testRes && (
                                            <div className={`p-3 rounded-xl border flex items-start gap-2.5 ${testRes.success ? 'bg-emerald-50 border-emerald-100 text-emerald-800' : 'bg-red-50 border-red-100 text-red-800'}`}>
                                                {testRes.success ? <CheckCircle2 size={16} className="mt-0.5 text-emerald-600 flex-shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 text-red-600 flex-shrink-0" />}
                                                <span>{testRes.message}</span>
                                            </div>
                                        )}

                                        {/* Sync History status result */}
                                        {syncRes && (
                                            <div className={`p-3 rounded-xl border flex items-start gap-2.5 ${syncRes.success ? 'bg-blue-50 border-blue-100 text-blue-800' : 'bg-red-50 border-red-100 text-red-800'}`}>
                                                {syncRes.success ? <CheckCircle2 size={16} className="mt-0.5 text-blue-600 flex-shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 text-red-600 flex-shrink-0" />}
                                                <span>{syncRes.message}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Right: Moonraker and Spool Settings Form */}
                                <div className="w-full xl:w-[480px] bg-gray-50/50 p-5 rounded-2xl border border-gray-100 space-y-4">
                                    <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider pb-1 border-b border-gray-100">Moonraker Connection Config</h4>

                                    <div className="grid grid-cols-3 gap-3">
                                        <div className="col-span-2">
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Host IP/Domain</label>
                                            <input
                                                type="text"
                                                value={config.moonraker_host}
                                                onChange={e => handleConfigChange(printer.id, 'moonraker_host', e.target.value)}
                                                placeholder="e.g. 192.168.1.100"
                                                className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all font-mono"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Port</label>
                                            <input
                                                type="number"
                                                value={config.moonraker_port}
                                                onChange={e => handleConfigChange(printer.id, 'moonraker_port', Number(e.target.value))}
                                                placeholder="7125"
                                                className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all font-mono"
                                            />
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="col-span-2">
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Mount Spool</label>
                                            <select
                                                value={config.mounted_spool || ''}
                                                onChange={e => handleConfigChange(printer.id, 'mounted_spool', e.target.value ? Number(e.target.value) : null)}
                                                className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all"
                                            >
                                                <option value="">-- Unmounted --</option>
                                                {spools.map(s => (
                                                    <option key={s.id} value={s.id}>{s.color_name} ({s.material})</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Avg Power (Watts)</label>
                                            <input
                                                type="number"
                                                value={config.power_rating_watts ?? 150}
                                                onChange={e => handleConfigChange(printer.id, 'power_rating_watts', Number(e.target.value))}
                                                className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all font-mono"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Elec Rate (€/kWh)</label>
                                            <input
                                                type="number"
                                                step="0.0001"
                                                value={config.electricity_cost_per_kwh ?? 0.25}
                                                onChange={e => handleConfigChange(printer.id, 'electricity_cost_per_kwh', Number(e.target.value))}
                                                className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-blue-100 focus:border-blue-500 outline-none transition-all font-mono"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                                        <div>
                                            {saveRes && (
                                                <span className={`text-xs font-semibold ${saveRes.success ? 'text-emerald-600' : 'text-red-500'}`}>
                                                    {saveRes.message}
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            onClick={() => handleSaveConfig(printer.id)}
                                            className="bg-slate-950 hover:bg-slate-800 text-white font-bold py-1.5 px-3 rounded-lg text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Save size={12} /> Save Config
                                        </button>
                                    </div>

                                    <div className="flex gap-2 pt-2 border-t border-gray-100">
                                        <button
                                            disabled={testingId === printer.id}
                                            onClick={() => handleTestConnection(printer.id)}
                                            className="flex-1 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 font-bold py-2 px-3 rounded-xl text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                        >
                                            {testingId === printer.id ? (
                                                <>
                                                    <Loader2 size={13} className="animate-spin text-gray-500" />
                                                    Testing...
                                                </>
                                            ) : (
                                                <>
                                                    <Wifi size={13} className="text-gray-500" />
                                                    Test Connection
                                                </>
                                            )}
                                        </button>
                                        <button
                                            disabled={syncingId === printer.id}
                                            onClick={() => handleSyncHistory(printer.id)}
                                            className="flex-1 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 font-bold py-2 px-3 rounded-xl text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                        >
                                            {syncingId === printer.id ? (
                                                <>
                                                    <Loader2 size={13} className="animate-spin text-blue-500" />
                                                    Syncing...
                                                </>
                                            ) : (
                                                <>
                                                    <RefreshCw size={13} className="text-blue-500" />
                                                    Sync Print History
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    }) : (
                        <div className="py-12 text-center bg-white rounded-3xl border border-dashed border-gray-200">
                            <h3 className="text-lg font-medium text-gray-900">No printers registered</h3>
                            <p className="text-gray-500 mt-1">Register your first 3D printer above to get started.</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Users Section (admins only) */}
            {user?.is_staff && <UserManagement />}

            <DeleteConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Delete Printer"
                message="Are you sure you want to delete this printer? This will not delete your past print jobs, but it will remove all connection settings."
                loading={deleting}
                error={deleteError}
            />
        </div>
    );
};

export default SettingsPage;
