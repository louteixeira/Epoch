import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJob, PrintJobSummary } from '../api/endpoints';
import { Clock, CheckCircle, Trash2 } from 'lucide-react';
import AddCreationModal from '../components/AddCreationModal';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import CreationDetailsModal from '../components/CreationDetailsModal';
import Pager from '../components/Pager';
import { useFittedPageSize } from '../hooks/useFittedPageSize';
import { revealTop } from '@/lib/utils';
import { NEEDS_SPOOL_VIEW } from '@/lib/links';
import { usePagedPrintJobs } from '../hooks/usePagedPrintJobs';
import { Card } from "@/components/ui/card";
import PageHeader from '../components/PageHeader';
import SegmentedControl from '../components/SegmentedControl';
import AddTile from '../components/AddTile';

interface CreationCardProps {
    id: number;
    title: string;
    duration: string;
    time: string;
    cost?: number;
    needsSpool?: boolean;
    thumbnail?: string | null;
    onDelete: (id: number) => void;
    onClick: () => void;
}

const CreationCard: React.FC<CreationCardProps> = ({ id, title, duration, time, cost, needsSpool, thumbnail, onDelete, onClick }) => (
    <Card onClick={onClick} className="group relative py-0 gap-0 hover:shadow-raised transition-[box-shadow,scale] duration-200 cursor-pointer active:scale-[0.98]">
        <div className="aspect-[4/3] relative overflow-hidden bg-fill">
            {/* The slicer's preview, or the title's initial for prints without one */}
            <div className="absolute inset-0 flex items-center justify-center text-3xl text-subtle font-semibold">
                {thumbnail ? <img src={thumbnail} alt="" className="w-full h-full object-contain p-3" /> : title[0]}
            </div>
            <div className="absolute top-2.5 right-2.5 material px-2 py-0.5 rounded-full text-xs font-medium text-foreground tabular-nums">
                {time}
            </div>
            {needsSpool && (
                <div className="absolute bottom-2.5 left-2.5 material px-2 py-0.5 rounded-full text-xs font-semibold text-warning">
                    Needs spool
                </div>
            )}

            {/* Delete button appears on hover */}
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onDelete(id);
                }}
                className="absolute top-2.5 left-2.5 p-1.5 rounded-full material text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                title="Delete Creation"
                aria-label="Delete Creation"
            >
                <Trash2 size={14} />
            </button>
        </div>
        <div className="px-4 py-3.5">
            <h3 className="font-semibold text-foreground truncate">{title}</h3>
            <div className="flex items-center justify-between mt-1 text-[13px] tabular-nums">
                <div className="flex items-center text-muted-foreground">
                    <span className="flex items-center text-success"><CheckCircle size={13} className="mr-1" /> Success</span>
                    <span className="mx-1.5 text-subtle">·</span>
                    <span className="flex items-center"><Clock size={13} className="mr-1" /> {duration}</span>
                </div>
                {cost !== undefined && cost >= 0 && (
                    <span className="font-semibold text-foreground">€{cost.toFixed(2)}</span>
                )}
            </div>
        </div>
    </Card>
);

// Height of a card below its 4:3 picture
const CARD_TEXT_HEIGHT = 72;

// As many cards as fill the rows that go in a height, leaving the last cell for "New Creation"
const fitGallery = (gallery: HTMLElement, height: number) => {
    const grid = gallery.querySelector<HTMLElement>(':scope > .grid');
    if (!grid) return 0;
    // The filter tabs, when they're shown, sit between the top of the gallery and its grid
    const tabsHeight = grid.getBoundingClientRect().top - gallery.getBoundingClientRect().top;
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(' ');
    const gap = parseFloat(style.rowGap) || 0;
    const cardHeight = parseFloat(columns[0]) * 0.75 + CARD_TEXT_HEIGHT;
    const rows = Math.floor((height - tabsHeight + gap) / (cardHeight + gap));
    return rows * columns.length - 1;
};

// needsSpoolOnly: open on the prints still missing a spool, as when the widget links here
const Creations: React.FC<{ needsSpoolOnly?: boolean }> = ({ needsSpoolOnly: initialNeedsSpool = false }) => {
    const [needsSpoolOnly, setNeedsSpoolOnly] = useState(initialNeedsSpool);
    const [summary, setSummary] = useState<PrintJobSummary | null>(null);
    const [summaryLoaded, setSummaryLoaded] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);

    // The gallery shows one page of successful prints, sized to the screen
    const gallery = useRef<HTMLDivElement>(null);
    const needingSpool = summary?.successful_needing_spool ?? 0;
    const showNeedsSpoolOnly = needsSpoolOnly && needingSpool > 0;
    // Measured once it's known whether the filter tabs are shown above the grid
    const fitted = useFittedPageSize(gallery, fitGallery, summaryLoaded ? needingSpool > 0 : undefined);
    const creations = usePagedPrintJobs(fitted?.count ?? null, 'SUCCESS', showNeedsSpoolOnly);

    const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    const [selectedJob, setSelectedJob] = useState<PrintJob | null>(null);
    const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

    const handleCardClick = (job: PrintJob) => {
        setSelectedJob(job);
        setIsDetailsModalOpen(true);
    };

    // The counts on the filter tabs
    const fetchSummary = async () => {
        try {
            setSummary(await api.getPrintJobSummary());
        } catch (error) {
            console.error("Failed to load creations", error);
        } finally {
            setSummaryLoaded(true);
        }
    };

    const fetchCreations = () => Promise.all([creations.reload(), fetchSummary()]);

    useEffect(() => {
        fetchSummary();
    }, []);

    const goToPage = async (target: number) => {
        await creations.goToPage(target);
        revealTop(gallery.current);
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
            await api.deletePrintJob(deleteTargetId);
            await fetchCreations();
            setIsDeleteModalOpen(false);
        } catch (error) {
            console.error("Failed to delete creation", error);
            setDeleteError("Failed to delete creation.");
        } finally {
            setDeleting(false);
            if (!deleteError) setDeleteTargetId(null);
        }
    };

    const filters = [
        { value: 'all', label: `All (${summary?.successful_jobs ?? 0})` },
        { value: NEEDS_SPOOL_VIEW, label: `Needs Spool (${needingSpool})` },
    ];

    return (
        <div className="space-y-8">
            <PageHeader title="Creations" subtitle="A gallery of your prints." />

            <div ref={gallery} className="space-y-6 scroll-mt-8" style={{ minHeight: fitted?.height }}>
                {/* Filter */}
                {needingSpool > 0 && (
                    <SegmentedControl
                        segments={filters}
                        value={showNeedsSpoolOnly ? NEEDS_SPOOL_VIEW : 'all'}
                        onChange={value => setNeedsSpoolOnly(value === NEEDS_SPOOL_VIEW)}
                    />
                )}

                {/* Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                    {!creations.loaded ? (
                        <div className="col-span-full p-12 text-center text-muted-foreground">Loading gallery…</div>
                    ) : creations.jobs.length > 0 ? creations.jobs.map(job => (
                        <CreationCard
                            key={job.id}
                            id={job.id}
                            title={job.print_name || 'Untitled Print'}
                            duration={`${Math.round((job.duration_seconds || 0) / 60)}m`}
                            time={new Date(job.started_at).toLocaleDateString()}
                            cost={job.cost?.total_cost}
                            needsSpool={job.needs_spool}
                            thumbnail={job.thumbnail}
                            onDelete={handleDeleteClick}
                            onClick={() => handleCardClick(job)}
                        />
                    )) : (
                        <div className="col-span-full py-16 px-6 text-center bg-card rounded-2xl shadow-card">
                            <div className="max-w-md mx-auto">
                                <h3 className="text-lg font-semibold text-foreground">No creations yet</h3>
                                <p className="text-muted-foreground mt-1">Add your first creation to start your gallery.</p>
                            </div>
                        </div>
                    )}

                    {/* Add New Ghost Card */}
                    <AddTile label="New Creation" onClick={() => setIsModalOpen(true)} />
                </div>
            </div>

            <Pager page={creations.page} totalPages={creations.totalPages} disabled={creations.loading} onChange={goToPage} />

            <AddCreationModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onCreationAdded={fetchCreations}
            />

            <DeleteConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Delete Creation"
                message="Are you sure you want to delete this creation from your gallery? This action cannot be undone."
                loading={deleting}
                error={deleteError}
            />

            <CreationDetailsModal
                isOpen={isDetailsModalOpen}
                onClose={() => setIsDetailsModalOpen(false)}
                job={selectedJob}
                onUpdate={async (updatedJob) => {
                    setSelectedJob(updatedJob);
                    await fetchCreations();
                }}
            />
        </div>
    );
};

export default Creations;

