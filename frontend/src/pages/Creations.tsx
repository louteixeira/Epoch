import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJob, PrintJobSummary } from '../api/endpoints';
import { Clock, CheckCircle, Plus, Trash2 } from 'lucide-react';
import AddCreationModal from '../components/AddCreationModal';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import CreationDetailsModal from '../components/CreationDetailsModal';
import Pager from '../components/Pager';
import { useFittedPageSize } from '../hooks/useFittedPageSize';
import { revealTop } from '@/lib/utils';
import { usePagedPrintJobs } from '../hooks/usePagedPrintJobs';
import { Card } from "@/components/ui/card";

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
    <Card onClick={onClick} className="group relative overflow-hidden rounded-2xl bg-white border border-gray-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 cursor-pointer">
        <div className="aspect-[4/3] relative overflow-hidden bg-gray-50">
            {/* The slicer's preview, or the title's initial for prints without one */}
            <div className={`absolute inset-0 bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center text-gray-400 font-medium group-hover:scale-105 transition-transform duration-500`}>
                {thumbnail ? <img src={thumbnail} alt="" className="w-full h-full object-contain p-2" /> : title[0]}
            </div>
            <div className="absolute top-3 right-3 bg-white/90 backdrop-blur-sm px-2 py-1 rounded-full text-xs font-bold text-gray-900 shadow-sm border border-gray-100">
                {time}
            </div>
            {needsSpool && (
                <div className="absolute bottom-3 left-3 bg-amber-100/95 backdrop-blur-sm px-2 py-1 rounded-full text-xs font-bold text-amber-800 shadow-sm border border-amber-200">
                    Needs spool
                </div>
            )}

            {/* Delete button appears on hover */}
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onDelete(id);
                }}
                className="absolute top-3 left-3 p-1.5 rounded-full bg-white/90 backdrop-blur-sm border border-gray-100 text-gray-400 hover:text-red-600 hover:bg-red-50 hover:scale-110 opacity-0 group-hover:opacity-100 transition-all duration-200 shadow-sm cursor-pointer"
                title="Delete Creation"
            >
                <Trash2 size={14} />
            </button>
        </div>
        <div className="p-5">
            <h3 className="font-bold text-gray-900 group-hover:text-emerald-600 transition-colors truncate">{title}</h3>
            <div className="flex items-center justify-between mt-2 text-sm">
                <div className="flex items-center text-gray-500">
                    <span className="flex items-center text-emerald-600"><CheckCircle size={14} className="mr-1" /> Success</span>
                    <span className="mx-2">•</span>
                    <span className="flex items-center"><Clock size={14} className="mr-1" /> {duration}</span>
                </div>
                {cost !== undefined && cost >= 0 && (
                    <span className="font-bold text-slate-900">€{cost.toFixed(2)}</span>
                )}
            </div>
        </div>
    </Card>
);

// Height of a card below its 4:3 picture
const CARD_TEXT_HEIGHT = 138;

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

const Creations: React.FC = () => {
    const [needsSpoolOnly, setNeedsSpoolOnly] = useState(false);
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
        { label: `All (${summary?.successful_jobs ?? 0})`, active: !showNeedsSpoolOnly, onClick: () => setNeedsSpoolOnly(false) },
        { label: `Needs spool (${needingSpool})`, active: showNeedsSpoolOnly, onClick: () => setNeedsSpoolOnly(true) },
    ];

    return (
        <div className="space-y-8">
            {/* Header */}
            <div>
                <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Creations</h1>
                <p className="text-gray-500 mt-1">A gallery of your prints.</p>
            </div>

            <div ref={gallery} className="space-y-8 scroll-mt-8" style={{ minHeight: fitted?.height }}>
                {/* Filter */}
                {needingSpool > 0 && (
                    <div className="flex space-x-1 border-b border-gray-100 pb-1">
                        {filters.map(tab => (
                            <button
                                key={tab.label}
                                onClick={tab.onClick}
                                className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors cursor-pointer ${tab.active
                                    ? 'text-blue-600 bg-blue-50/50 border-b-2 border-blue-600'
                                    : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
                                    }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                )}

                {/* Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                    {!creations.loaded ? (
                        <div className="col-span-full p-12 text-center text-gray-400">Loading gallery...</div>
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
                        <div className="col-span-full py-16 text-center bg-gray-50 rounded-3xl border border-dashed border-gray-200">
                            <div className="max-w-md mx-auto">
                                <h3 className="text-lg font-medium text-gray-900">No creations yet</h3>
                                <p className="text-gray-500 mt-1">Add your first creation to start your gallery.</p>
                            </div>
                        </div>
                    )}

                    {/* Add New Ghost Card */}
                    <button
                        onClick={() => setIsModalOpen(true)}
                        className="group flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50/30 transition-all h-full min-h-[160px] cursor-pointer"
                    >
                        <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mb-3 group-hover:bg-blue-100 transition-all">
                            <Plus className="text-gray-400 group-hover:text-blue-600" size={20} />
                        </div>
                        <span className="text-sm font-bold text-gray-400 group-hover:text-blue-600">New Creation</span>
                    </button>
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

