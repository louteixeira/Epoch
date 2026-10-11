import React, { useState, useEffect } from 'react';
import { Search, Plus, Trash2, ArchiveRestore } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Material, Spool } from '../api/endpoints';
import AddSpoolModal from '../components/AddSpoolModal';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';

// Can't clash with a material code: those are all upper case
const ARCHIVED_TAB = 'Archived';

const SpoolCard = ({ spool, onDelete, onRestore }: { spool: Spool, onDelete: (id: number) => void, onRestore: (id: number) => void }) => {
    // Convert backend weight fields (might be strings or numbers depending on backend strictness, but interface says number)
    // Ensure we handle defaults safely
    const initial = spool.weight_initial_g || 1000;
    const remaining = spool.weight_remaining_g || 0;
    const percentage = Math.min(100, Math.max(0, (remaining / initial) * 100));

    return (
        <div className={`group bg-white rounded-2xl p-5 border border-gray-100 shadow-sm hover:shadow-lg transition-all duration-300 hover:-translate-y-1 relative ${spool.archived_at ? 'opacity-70 hover:opacity-100' : ''}`}>
            <div className="flex items-start justify-between mb-4">
                <div
                    className="w-10 h-10 rounded-full shadow-inner border border-black/5"
                    style={{ backgroundColor: spool.color_hex }}
                />
                <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-400 bg-gray-50 px-2 py-1 rounded-md">{spool.material}</span>
                    {spool.archived_at ? (
                        <button
                            onClick={() => onRestore(spool.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-all duration-200 cursor-pointer"
                            title="Restore to inventory"
                        >
                            <ArchiveRestore size={14} />
                        </button>
                    ) : (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete(spool.id);
                            }}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all duration-200 cursor-pointer"
                            title="Delete Spool"
                        >
                            <Trash2 size={14} />
                        </button>
                    )}
                </div>
            </div>

            <h4 className="font-bold text-gray-900 group-hover:text-blue-600 transition-colors mb-0.5">{spool.color_name}</h4>
            <div className="flex justify-between items-baseline mb-4">
                <p className="text-xs text-gray-400">{spool.brand}</p>
                <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                    {spool.price ? `€${parseFloat(spool.price).toFixed(2)}` : '€--'}
                </span>
            </div>

            <div className="space-y-2">
                <div className="flex justify-between text-xs font-medium">
                    <span className="text-gray-500">Remaining</span>
                    <span className="text-gray-900">{remaining.toFixed(0)} / {initial.toFixed(0)}g</span>
                </div>
                <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full ${percentage < 20 ? 'bg-red-500' : 'bg-gray-800'}`}
                        style={{ width: `${percentage}%` }}
                    />
                </div>
            </div>
        </div>
    );
};

const Inventory: React.FC = () => {
    const [filter, setFilter] = useState('All');
    const [spools, setSpools] = useState<Spool[]>([]);
    const [archivedSpools, setArchivedSpools] = useState<Spool[]>([]);
    const [materials, setMaterials] = useState<Material[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);

    const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    const fetchData = async () => {
        try {
            const [data, archived] = await Promise.all([api.getSpools(), api.getSpools(true)]);
            setSpools(data);
            setArchivedSpools(archived);
        } catch (err) {
            setError('Failed to load inventory');
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        api.getMaterials().then(setMaterials).catch(console.error);
    }, []);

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
            await api.deleteSpool(deleteTargetId);
            await fetchData();
            setIsDeleteModalOpen(false);
        } catch (err) {
            console.error("Failed to delete spool", err);
            setDeleteError("Failed to delete spool.");
        } finally {
            setDeleting(false);
            if (!deleteError) setDeleteTargetId(null);
        }
    };

    const handleRestore = async (id: number) => {
        try {
            await api.restoreSpool(id);
            await fetchData();
        } catch (err) {
            console.error("Failed to restore spool", err);
        }
    };

    // One tab per material that's actually in the inventory, and one for archived spools when there are any
    const tabs = [
        { code: 'All', label: 'All' },
        ...materials.filter(m => spools.some(s => s.material === m.code)),
        ...(archivedSpools.length > 0 ? [{ code: ARCHIVED_TAB, label: ARCHIVED_TAB }] : []),
    ];
    const activeFilter = tabs.some(tab => tab.code === filter) ? filter : 'All';
    const showingArchived = activeFilter === ARCHIVED_TAB;

    const filteredSpools = showingArchived
        ? archivedSpools
        : spools.filter(spool => activeFilter === 'All' || spool.material === activeFilter);

    if (loading) return <div className="p-8 text-center text-gray-500">Loading inventory...</div>;
    if (error) return <div className="p-8 text-center text-red-500">{error}</div>;

    return (
        <div className="space-y-8">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Inventory</h1>
                    <p className="text-gray-500 mt-1">Manage your filament inventory.</p>
                </div>
                <div className="flex space-x-3">
                    <div className="relative group">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" size={18} />
                        <input
                            type="text"
                            placeholder="Search..."
                            className="pl-10 pr-4 py-2 bg-white border border-gray-200 rounded-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500 w-64 transition-all"
                        />
                    </div>
                </div>
            </div>

            {/* Tabs / Filter */}
            <div className="flex space-x-1 border-b border-gray-100 pb-1">
                {tabs.map(tab => (
                    <button
                        key={tab.code}
                        onClick={() => setFilter(tab.code)}
                        className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${activeFilter === tab.code
                            ? 'text-blue-600 bg-blue-50/50 border-b-2 border-blue-600'
                            : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
                            }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredSpools.map(spool => (
                    <SpoolCard
                        key={spool.id}
                        spool={spool}
                        onDelete={handleDeleteClick}
                        onRestore={handleRestore}
                    />
                ))}

                {/* Add New Ghost Card */}
                {!showingArchived && (
                    <button
                        onClick={() => setIsModalOpen(true)}
                        className="group flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50/30 transition-all h-full min-h-[160px] cursor-pointer"
                    >
                        <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mb-3 group-hover:bg-blue-100 transition-all">
                            <Plus className="text-gray-400 group-hover:text-blue-600" size={20} />
                        </div>
                        <span className="text-sm font-bold text-gray-400 group-hover:text-blue-600">New Spool</span>
                    </button>
                )}
            </div>

            <AddSpoolModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSpoolAdded={fetchData}
                materials={materials}
            />

            <DeleteConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Delete Spool"
                message="Are you sure you want to remove this spool from your inventory?"
                warningMessage="A spool that was used in prints is archived instead of deleted, so those prints keep their spool and cost. You can restore it from the Archived tab."
                loading={deleting}
                error={deleteError}
            />
        </div>
    );
};

export default Inventory;
