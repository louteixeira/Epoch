import React, { useState, useEffect } from 'react';
import { Search, Trash2, ArchiveRestore } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Material, Spool } from '../api/endpoints';
import AddSpoolModal from '../components/AddSpoolModal';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import PageHeader from '../components/PageHeader';
import SegmentedControl from '../components/SegmentedControl';
import AddTile from '../components/AddTile';

// Can't clash with a material code: those are all upper case
const ARCHIVED_TAB = 'Archived';

const SpoolCard = ({ spool, onDelete, onRestore }: { spool: Spool, onDelete: (id: number) => void, onRestore: (id: number) => void }) => {
    // Convert backend weight fields (might be strings or numbers depending on backend strictness, but interface says number)
    // Ensure we handle defaults safely
    const initial = spool.weight_initial_g || 1000;
    const remaining = spool.weight_remaining_g || 0;
    const percentage = Math.min(100, Math.max(0, (remaining / initial) * 100));

    return (
        <div className={`group bg-card rounded-2xl p-5 shadow-card hover:shadow-raised transition-shadow duration-200 relative ${spool.archived_at ? 'opacity-70 hover:opacity-100' : ''}`}>
            <div className="flex items-start justify-between mb-4">
                <div
                    className="w-10 h-10 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]"
                    style={{ backgroundColor: spool.color_hex }}
                />
                <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-muted-foreground bg-fill px-2 py-0.5 rounded-md">{spool.material}</span>
                    {spool.archived_at ? (
                        <button
                            onClick={() => onRestore(spool.id)}
                            className="p-1.5 rounded-full text-primary hover:bg-primary/10"
                            title="Restore to inventory"
                            aria-label="Restore to inventory"
                        >
                            <ArchiveRestore size={14} />
                        </button>
                    ) : (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete(spool.id);
                            }}
                            className="p-1.5 rounded-full text-subtle hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            title="Delete Spool"
                            aria-label="Delete Spool"
                        >
                            <Trash2 size={14} />
                        </button>
                    )}
                </div>
            </div>

            <h4 className="font-semibold text-foreground truncate">{spool.color_name}</h4>
            <div className="flex justify-between items-baseline gap-2 mb-4">
                <p className="text-[13px] text-muted-foreground truncate">{spool.brand}</p>
                <span className="text-[13px] font-medium text-foreground tabular-nums">
                    {spool.price ? `€${parseFloat(spool.price).toFixed(2)}` : '€--'}
                </span>
            </div>

            <div className="space-y-2">
                <div className="flex justify-between text-xs font-medium tabular-nums">
                    <span className="text-muted-foreground">Remaining</span>
                    <span className="text-foreground">{remaining.toFixed(0)} / {initial.toFixed(0)}g</span>
                </div>
                <div className="h-1.5 w-full bg-fill rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full ${percentage < 20 ? 'bg-destructive' : 'bg-success'}`}
                        style={{ width: `${percentage}%` }}
                    />
                </div>
            </div>
        </div>
    );
};

const Inventory: React.FC = () => {
    const [filter, setFilter] = useState('All');
    const [search, setSearch] = useState('');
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

    const query = search.trim().toLowerCase();
    const filteredSpools = (showingArchived
        ? archivedSpools
        : spools.filter(spool => activeFilter === 'All' || spool.material === activeFilter)
    ).filter(spool => !query || [spool.color_name, spool.brand, spool.material].some(text => text?.toLowerCase().includes(query)));

    if (loading) return <div className="p-8 text-center text-muted-foreground">Loading inventory…</div>;
    if (error) return <div className="p-8 text-center text-destructive">{error}</div>;

    return (
        <div className="space-y-8">
            <PageHeader title="Inventory" subtitle="Manage your filament inventory.">
                <div className="relative w-full md:w-64">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle pointer-events-none" size={16} />
                    <input
                        type="search"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Search"
                        aria-label="Search spools"
                        className="w-full h-9 pl-8 pr-3 bg-fill rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:bg-card focus:ring-3 focus:ring-ring/25"
                    />
                </div>
            </PageHeader>

            <SegmentedControl
                segments={tabs.map(tab => ({ value: tab.code, label: tab.label }))}
                value={activeFilter}
                onChange={setFilter}
            />

            {/* Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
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
                    <AddTile label="New Spool" onClick={() => setIsModalOpen(true)} />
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
