import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { Printer, Spool } from '../api/endpoints';
import {
    Plus, Trash2, Wifi, RefreshCw,
    CheckCircle2, AlertTriangle, Save, Loader2, Disc, ChevronDown, ChevronRight, LogOut
} from 'lucide-react';
import ConfirmationModal, { SignOutConfirmation } from '../components/ConfirmationModal';
import PrinterSlots from '../components/PrinterSlots';
import CameraPreview, { CameraFound } from '../modules/camera/CameraPreview';
import ModuleSettings from '../components/ModuleSettings';
import CurrencySettings from '../components/CurrencySettings';
import UserManagement from '../components/UserManagement';
import PageHeader from '../components/PageHeader';
import ThemeToggle from '../components/ThemeToggle';
import { useAuth } from '../context/AuthContext';
import { useModule } from '@/lib/modules';
import { useMoney } from '@/lib/currency';

const SettingsPage: React.FC = () => {
    const { user, logout } = useAuth();
    const camera = useModule('camera');
    const { symbol } = useMoney();
    const [isSignOutOpen, setIsSignOutOpen] = useState(false);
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
                    camera_url: p.camera_url || '',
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
                camera_url: (config.camera_url || '').trim(),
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

    if (loading) return <div className="p-12 text-center text-muted-foreground">Loading settings…</div>;
    if (error) return <div className="p-12 text-center text-destructive">{error}</div>;

    return (
        <div className="space-y-10 text-foreground">
            <PageHeader title="Settings" subtitle="Configure your 3D printers, Moonraker network setups, and spool mounting.">
                {/* Wide screens have these in the sidebar; the tab bar has no room for them */}
                <ThemeToggle className="md:hidden" />
                <button
                    onClick={() => setIsSignOutOpen(true)}
                    className="md:hidden h-9 px-4 bg-fill hover:bg-fill-strong text-destructive font-medium rounded-lg flex items-center gap-1.5 text-sm"
                >
                    <LogOut size={16} /> Sign Out
                </button>
            </PageHeader>
            <SignOutConfirmation isOpen={isSignOutOpen} onClose={() => setIsSignOutOpen(false)} onConfirm={logout} />

            {/* Printers Section */}
            <div className="space-y-6">
                <div className="flex justify-between items-center">
                    <h2 className="text-xl font-semibold text-foreground">Printers</h2>
                    <div className="flex gap-2">
                        {!isAdding && (
                            // One split button: collapse toggle on the left, Discover on the right
                            <div className="flex rounded-lg overflow-hidden bg-fill divide-x divide-border text-primary">
                                {hasScanned && (
                                    <button
                                        onClick={() => setShowDiscovered(!showDiscovered)}
                                        aria-expanded={showDiscovered}
                                        title={showDiscovered ? 'Collapse discovered printers' : 'Show discovered printers'}
                                        className="px-2.5 hover:bg-fill-strong"
                                    >
                                        {showDiscovered ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                    </button>
                                )}
                                <button
                                    onClick={handleDiscoverPrinters}
                                    disabled={isDiscovering}
                                    className="h-9 px-4 font-medium hover:bg-fill-strong flex items-center gap-1.5 text-sm disabled:opacity-70 disabled:cursor-not-allowed"
                                >
                                    {isDiscovering ? <Loader2 size={16} className="animate-spin" /> : <Wifi size={16} />}
                                    {isDiscovering ? 'Scanning…' : 'Discover'}
                                </button>
                            </div>
                        )}
                        {!isAdding && (
                            <button
                                onClick={() => setIsAdding(true)}
                                className="h-9 px-4 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg flex items-center gap-1.5 text-sm"
                            >
                                <Plus size={16} /> Add Printer
                            </button>
                        )}
                    </div>
                </div>

                {/* Discovered Printers List */}
                {showDiscovered && !isAdding && (
                    <div className="bg-card rounded-2xl p-6 shadow-card space-y-4">
                        <div className="flex justify-between items-center">
                            <h3 className="text-lg font-semibold text-foreground">Discovered Printers</h3>
                        </div>
                        {discoverError ? (
                            <p className="text-destructive text-sm">{discoverError}</p>
                        ) : discoveredPrinters.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {discoveredPrinters.map((dp, idx) => {
                                    const alreadyAdded = printers.some(
                                        p => p.moonraker_host === dp.host && Number(p.moonraker_port) === Number(dp.port)
                                    );
                                    // Discovery finds OctoPrint too, but only Moonraker can be synced so far
                                    const unsupported = dp.type === 'octoprint';
                                    return (
                                        <div key={idx} className={`bg-fill rounded-xl p-4 flex items-center justify-between ${alreadyAdded || unsupported ? 'opacity-60' : ''}`}>
                                            <div>
                                                <h4 className="font-semibold text-foreground">{dp.name}</h4>
                                                <p className="text-xs text-muted-foreground font-mono mt-0.5">{dp.host}:{dp.port} ({dp.type})</p>
                                            </div>
                                            {alreadyAdded ? (
                                                <span className="flex items-center gap-1.5 text-xs font-semibold text-success">
                                                    <CheckCircle2 size={14} /> Already added
                                                </span>
                                            ) : unsupported ? (
                                                <span className="text-xs font-semibold text-muted-foreground">OctoPrint: not supported yet</span>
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
                                                    className="h-7 px-3 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-full text-xs"
                                                >
                                                    Use This
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-muted-foreground text-sm">
                                {isDiscovering
                                    ? 'Scanning your network…'
                                    : 'No printers found on the local network. Add one manually with its IP address.'}
                            </p>
                        )}
                    </div>
                )}

                {/* Add Printer Form */}
                {isAdding && (
                    <form onSubmit={handleCreatePrinter} className="bg-card rounded-2xl p-6 shadow-card space-y-4 max-w-2xl">
                        <h3 className="text-lg font-semibold text-foreground">Add New Printer</h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Nickname</label>
                                <input
                                    type="text"
                                    required
                                    value={newPrinter.name}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, name: e.target.value }))}
                                    placeholder="e.g. Creality K1"
                                    className="w-full field"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Manufacturer</label>
                                <input
                                    type="text"
                                    value={newPrinter.brand}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, brand: e.target.value }))}
                                    placeholder="e.g. Creality"
                                    className="w-full field"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Model</label>
                                <input
                                    type="text"
                                    value={newPrinter.model}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, model: e.target.value }))}
                                    placeholder="e.g. K1 Max"
                                    className="w-full field"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Moonraker IP/Host</label>
                                <input
                                    type="text"
                                    value={newPrinter.moonraker_host}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, moonraker_host: e.target.value }))}
                                    placeholder="e.g. 192.168.1.100"
                                    className="w-full field"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Port</label>
                                <input
                                    type="number"
                                    value={newPrinter.moonraker_port}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, moonraker_port: Number(e.target.value) }))}
                                    placeholder="7125"
                                    className="w-full field"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Average Power (Watts)</label>
                                <input
                                    type="number"
                                    required
                                    value={newPrinter.power_rating_watts}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, power_rating_watts: Number(e.target.value) }))}
                                    placeholder="e.g. 150"
                                    className="w-full field"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-muted-foreground mb-1">Electricity Rate ({symbol}/kWh)</label>
                                <input
                                    type="number"
                                    step="0.0001"
                                    required
                                    value={newPrinter.electricity_cost_per_kwh}
                                    onChange={e => setNewPrinter(prev => ({ ...prev, electricity_cost_per_kwh: Number(e.target.value) }))}
                                    placeholder="e.g. 0.25"
                                    className="w-full field"
                                />
                            </div>
                        </div>

                        <div className="pt-2">
                            <label className="block text-xs font-medium text-muted-foreground mb-1">Initial Spool Mount</label>
                            <select
                                value={newPrinter.mounted_spool}
                                onChange={e => setNewPrinter(prev => ({ ...prev, mounted_spool: e.target.value }))}
                                className="w-full field"
                            >
                                <option value="">-- No Spool Mounted --</option>
                                {spools.map(s => (
                                    <option key={s.id} value={s.id}>{s.color_name} - {s.material} ({s.brand})</option>
                                ))}
                            </select>
                        </div>

                        {addError && (
                            <p className="text-xs text-destructive font-semibold">{addError}</p>
                        )}

                        <div className="flex justify-end gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setIsAdding(false)}
                                className="h-9 px-4 bg-fill hover:bg-fill-strong text-foreground font-medium rounded-lg text-sm"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="h-9 px-4 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg text-sm"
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
                            <div key={printer.id} className="bg-card rounded-2xl p-6 shadow-card flex flex-col xl:flex-row gap-6 relative group">
                                {/* Left: Info and Status */}
                                <div className="flex-1 space-y-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <h3 className="text-xl font-semibold text-foreground">{printer.name}</h3>
                                            <p className="text-sm text-muted-foreground mt-0.5">{printer.brand} · {printer.model}</p>
                                        </div>
                                        <button
                                            onClick={() => handleDeleteClick(printer.id)}
                                            className="-mr-2 p-2 rounded-full text-subtle hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                            title="Delete Printer"
                                            aria-label="Delete Printer"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>

                                    {/* Mounted Spool Display */}
                                    <div className="bg-fill p-4 rounded-xl flex items-center gap-3">
                                        <Disc className="text-subtle" size={20} />
                                        <div className="flex-1">
                                            <span className="block text-xs font-medium text-muted-foreground">Mounted Spool</span>
                                            {activeSpool ? (
                                                <div className="flex items-center gap-2 mt-1">
                                                    <div
                                                        className="w-3.5 h-3.5 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.1)]"
                                                        style={{ backgroundColor: activeSpool.color_hex }}
                                                    />
                                                    <span className="font-semibold text-sm text-foreground">
                                                        {activeSpool.color_name} {activeSpool.material}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground">({activeSpool.brand})</span>
                                                </div>
                                            ) : (
                                                <span className="text-sm font-semibold text-subtle block mt-0.5">No filament mounted</span>
                                            )}
                                        </div>
                                    </div>

                                    <PrinterSlots printerId={printer.id} spools={spools} onSwapped={() => api.getSpools().then(setSpools).catch(console.error)} />

                                    {/* Action Center (Test / Sync status) */}
                                    <div className="space-y-2 text-sm">
                                        {/* Connection status result */}
                                        {testRes && (
                                            <div className={`p-3 rounded-xl flex items-start gap-2.5 ${testRes.success ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive'}`}>
                                                {testRes.success ? <CheckCircle2 size={16} className="mt-0.5 text-success flex-shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 text-destructive flex-shrink-0" />}
                                                <span>{testRes.message}</span>
                                            </div>
                                        )}

                                        {/* Sync History status result */}
                                        {syncRes && (
                                            <div className={`p-3 rounded-xl flex items-start gap-2.5 ${syncRes.success ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'}`}>
                                                {syncRes.success ? <CheckCircle2 size={16} className="mt-0.5 text-primary flex-shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 text-destructive flex-shrink-0" />}
                                                <span>{syncRes.message}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Right: Moonraker and Spool Settings Form */}
                                <div className="w-full xl:w-[480px] bg-fill p-5 rounded-xl space-y-4">
                                    <h4 className="text-[13px] font-medium text-muted-foreground">Moonraker Connection Config</h4>

                                    <div className="grid grid-cols-3 gap-3">
                                        <div className="col-span-2">
                                            <label className="block text-[11px] font-medium text-muted-foreground mb-1">Host IP/Domain</label>
                                            <input
                                                type="text"
                                                value={config.moonraker_host}
                                                onChange={e => handleConfigChange(printer.id, 'moonraker_host', e.target.value)}
                                                placeholder="e.g. 192.168.1.100"
                                                className="w-full field font-mono bg-card"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-medium text-muted-foreground mb-1">Port</label>
                                            <input
                                                type="number"
                                                value={config.moonraker_port}
                                                onChange={e => handleConfigChange(printer.id, 'moonraker_port', Number(e.target.value))}
                                                placeholder="7125"
                                                className="w-full field font-mono bg-card"
                                            />
                                        </div>
                                    </div>

                                    {camera && <div>
                                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Camera</label>
                                        <input
                                            type="text"
                                            value={config.camera_url ?? ''}
                                            onChange={e => handleConfigChange(printer.id, 'camera_url', e.target.value)}
                                            placeholder="Leave empty to find it automatically"
                                            className="w-full field font-mono bg-card"
                                        />
                                        <CameraFound key={printer.camera_url} printerId={printer.id} typed={config.camera_url ?? ''} />
                                        <p className="mt-0.5 mb-2 text-[11px] text-subtle">Only if Epoch can't find it: an MJPEG stream address, e.g. http://192.168.1.100:8080/?action=stream. Save to try a new one.</p>
                                        <CameraPreview printerId={printer.id} savedUrl={printer.camera_url} />
                                    </div>}

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="col-span-2">
                                            <label className="block text-[11px] font-medium text-muted-foreground mb-1">Mount Spool</label>
                                            <select
                                                value={config.mounted_spool || ''}
                                                onChange={e => handleConfigChange(printer.id, 'mounted_spool', e.target.value ? Number(e.target.value) : null)}
                                                className="w-full field bg-card"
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
                                            <label className="block text-[11px] font-medium text-muted-foreground mb-1">Avg Power (Watts)</label>
                                            <input
                                                type="number"
                                                value={config.power_rating_watts ?? 150}
                                                onChange={e => handleConfigChange(printer.id, 'power_rating_watts', Number(e.target.value))}
                                                className="w-full field font-mono bg-card"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-medium text-muted-foreground mb-1">Elec Rate ({symbol}/kWh)</label>
                                            <input
                                                type="number"
                                                step="0.0001"
                                                value={config.electricity_cost_per_kwh ?? 0.25}
                                                onChange={e => handleConfigChange(printer.id, 'electricity_cost_per_kwh', Number(e.target.value))}
                                                className="w-full field font-mono bg-card"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-1">
                                        <div>
                                            {saveRes && (
                                                <span className={`text-xs font-semibold ${saveRes.success ? 'text-success' : 'text-destructive'}`}>
                                                    {saveRes.message}
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            onClick={() => handleSaveConfig(printer.id)}
                                            className="h-7 px-3 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-full text-xs flex items-center gap-1.5"
                                        >
                                            <Save size={12} /> Save Config
                                        </button>
                                    </div>

                                    <div className="flex gap-2 pt-1">
                                        <button
                                            disabled={testingId === printer.id}
                                            onClick={() => handleTestConnection(printer.id)}
                                            className="flex-1 h-9 bg-card hover:bg-fill-strong text-primary font-medium px-3 rounded-lg text-[13px] shadow-card flex items-center justify-center gap-1.5 disabled:opacity-50"
                                        >
                                            {testingId === printer.id ? (
                                                <>
                                                    <Loader2 size={13} className="animate-spin" />
                                                    Testing…
                                                </>
                                            ) : (
                                                <>
                                                    <Wifi size={13} />
                                                    Test Connection
                                                </>
                                            )}
                                        </button>
                                        <button
                                            disabled={syncingId === printer.id}
                                            onClick={() => handleSyncHistory(printer.id)}
                                            className="flex-1 h-9 bg-card hover:bg-fill-strong text-primary font-medium px-3 rounded-lg text-[13px] shadow-card flex items-center justify-center gap-1.5 disabled:opacity-50"
                                        >
                                            {syncingId === printer.id ? (
                                                <>
                                                    <Loader2 size={13} className="animate-spin" />
                                                    Syncing…
                                                </>
                                            ) : (
                                                <>
                                                    <RefreshCw size={13} />
                                                    Sync Print History
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    }) : (
                        <div className="py-12 px-6 text-center bg-card rounded-2xl shadow-card">
                            <h3 className="text-lg font-semibold text-foreground">No printers registered</h3>
                            <p className="text-muted-foreground mt-1">Register your first 3D printer above to get started.</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Currency, Modules and Users Sections (admins only) */}
            {user?.is_staff && <CurrencySettings />}
            {user?.is_staff && <ModuleSettings printers={printers} />}
            {user?.is_staff && <UserManagement />}

            <ConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Delete Printer"
                message="Are you sure you want to delete this printer? This will not delete your past jobs, but it will remove all connection settings."
                loading={deleting}
                error={deleteError}
            />
        </div>
    );
};

export default SettingsPage;
