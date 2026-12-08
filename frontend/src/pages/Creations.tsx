import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import type { GalleryCard as GalleryEntry, Print, PrintJob, PrintJobSummary } from '../api/endpoints';
import { Clock, CheckCircle, Trash2, Layers, Circle, Plus } from 'lucide-react';
import AddCreationModal from '../components/AddCreationModal';
import ConfirmationModal from '../components/ConfirmationModal';
import CreationDetailsModal from '../components/CreationDetailsModal';
import PrintDetailsModal from '../components/PrintDetailsModal';
import Pager from '../components/Pager';
import { useFittedPageSize } from '../hooks/useFittedPageSize';
import { usePagedList } from '../hooks/usePagedList';
import { cn, revealTop } from '@/lib/utils';
import { formatDuration } from '@/lib/estimates';
import { jobTitle } from '@/lib/jobStatus';
import { NEEDS_SPOOL_VIEW } from '@/lib/links';
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import PageHeader from '../components/PageHeader';
import SegmentedControl from '../components/SegmentedControl';
import SearchField from '../components/SearchField';
import Money from '@/components/Money';

// The gallery's views: every card, or those with filament missing a spool
const ALL_VIEW = 'all';
type View = typeof ALL_VIEW | typeof NEEDS_SPOOL_VIEW;

// Names a card for React and for the selection: 'print:3', 'job:12'
const cardKey = (card: GalleryEntry) => (card.type === 'print' ? `print:${card.print.id}` : `job:${card.job.id}`);

interface GalleryCardProps {
    title: string;
    thumbnail?: string | null;
    time: string;
    // Over the picture: top left, bottom left and bottom right
    corner?: React.ReactNode;
    badge?: React.ReactNode;
    tag?: React.ReactNode;
    meta: React.ReactNode;
    cost?: number;
    selected?: boolean;
    onClick: () => void;
}

// A picture with a title and one line of details below it
const GalleryCard: React.FC<GalleryCardProps> = ({ title, thumbnail, time, corner, badge, tag, meta, cost, selected, onClick }) => (
    <Card
        onClick={onClick}
        className={cn(
            'group relative py-0 gap-0 hover:shadow-raised transition-[box-shadow,scale] duration-200 cursor-pointer active:scale-[0.98]',
            selected && 'ring-2 ring-primary',
        )}
    >
        <div className="aspect-[4/3] relative overflow-hidden bg-fill">
            {/* The slicer's preview, or the title's initial for prints without one */}
            <div className="absolute inset-0 flex items-center justify-center text-3xl text-subtle font-semibold">
                {thumbnail ? <img src={thumbnail} alt="" className="w-full h-full object-contain p-3" /> : title[0]}
            </div>
            <div className="absolute top-2.5 right-2.5 material px-2 py-0.5 rounded-full text-xs font-medium text-foreground tabular-nums">
                {time}
            </div>
            {corner}
            <div className="absolute bottom-2.5 inset-x-2.5 flex items-end justify-between gap-2">
                <div className="shrink-0">{badge}</div>
                <div className="min-w-0">{tag}</div>
            </div>
        </div>
        <div className="px-4 py-3.5">
            <h3 className="font-semibold text-foreground truncate">{title}</h3>
            <div className="flex items-center justify-between mt-1 text-[13px] tabular-nums">
                <div className="flex items-center text-muted-foreground min-w-0">{meta}</div>
                {cost !== undefined && cost >= 0 && (
                    <span className="font-semibold text-foreground"><Money amount={cost} /></span>
                )}
            </div>
        </div>
    </Card>
);

const Chip: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
    <div className={cn('material px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 min-w-0', className)}>
        {children}
    </div>
);

// The circle a card shows while choosing cards to group
const SelectionMark: React.FC<{ chosen: boolean }> = ({ chosen }) => (
    <div className="absolute top-2.5 left-2.5 rounded-full material p-0.5" aria-hidden>
        {chosen
            ? <CheckCircle size={20} className="text-primary fill-primary/15" />
            : <Circle size={20} className="text-subtle" />}
    </div>
);

const NeedsSpool = () => <Chip className="font-semibold text-warning">Needs spool</Chip>;

// A card's picture, small and round, for the bar that lists what's chosen
const ChosenThumb: React.FC<{ card: GalleryEntry }> = ({ card }) => {
    const [thumbnail, title] = card.type === 'print'
        ? [card.print.thumbnail, card.print.name]
        : [card.job.thumbnail, card.job.print_name];
    return (
        <div className="w-7 h-7 rounded-full bg-fill ring-2 ring-card overflow-hidden flex items-center justify-center text-xs font-semibold text-subtle shrink-0" title={title}>
            {thumbnail ? <img src={thumbnail} alt="" className="w-full h-full object-contain" /> : title?.[0]}
        </div>
    );
};

// How many chosen cards the bar shows pictures of
const CHOSEN_THUMBS = 4;

// How long typing pauses before the gallery searches
const SEARCH_DELAY_MS = 300;

const shortDate = (date: string | null) => (date ? new Date(date).toLocaleDateString() : '');

// Height of a card below its 4:3 picture
const CARD_TEXT_HEIGHT = 72;

// As many cards as fill the rows that go in a height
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
    return rows * columns.length;
};

// needsSpoolOnly: open on the cards still missing a spool, as when the widget links here
const Creations: React.FC<{ needsSpoolOnly?: boolean }> = ({ needsSpoolOnly = false }) => {
    const [view, setView] = useState<View>(needsSpoolOnly ? NEEDS_SPOOL_VIEW : ALL_VIEW);
    const [summary, setSummary] = useState<PrintJobSummary | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);

    // What's typed in the search field, and what the gallery searched for once typing paused
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    useEffect(() => {
        const timer = window.setTimeout(() => setSearch(searchInput.trim()), SEARCH_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [searchInput]);

    // The gallery shows one page of cards, sized to the screen: a card for each
    // print, and for each successful job that's in no print
    const gallery = useRef<HTMLDivElement>(null);
    const needingSpool = summary?.gallery_cards_needing_spool ?? 0;
    const showNeedsSpoolOnly = view === NEEDS_SPOOL_VIEW && needingSpool > 0;
    // Measured once it's known whether the filter tabs are shown in the toolbar above the grid
    const fitted = useFittedPageSize(gallery, fitGallery, summary ? needingSpool > 0 : undefined);
    const cards = usePagedList(
        fitted?.count ?? null,
        (page, size) => api.getGalleryPage(page, size, showNeedsSpoolOnly, search),
        `${showNeedsSpoolOnly} ${search}`,
    );

    const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    const [selectedJob, setSelectedJob] = useState<PrintJob | null>(null);
    const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

    const [openPrint, setOpenPrint] = useState<Print | null>(null);
    const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

    // Choosing cards to group into one print; the choice is kept across pages and searches
    const [selecting, setSelecting] = useState(false);
    const [chosen, setChosen] = useState<Map<string, GalleryEntry>>(new Map());
    const [grouping, setGrouping] = useState(false);
    const [groupError, setGroupError] = useState('');

    const stopSelecting = () => {
        setSelecting(false);
        setChosen(new Map());
        setGroupError('');
    };

    const toggleChosen = (card: GalleryEntry) => setChosen(prev => {
        const next = new Map(prev);
        if (!next.delete(cardKey(card))) next.set(cardKey(card), card);
        return next;
    });

    const openCard = (card: GalleryEntry) => {
        if (selecting) return toggleChosen(card);
        if (card.type === 'print') {
            setOpenPrint(card.print);
            setIsPrintModalOpen(true);
        } else {
            setSelectedJob(card.job);
            setIsDetailsModalOpen(true);
        }
    };

    // The counts on the filter tabs
    const fetchSummary = async () => {
        try {
            setSummary(await api.getPrintJobSummary());
        } catch (error) {
            console.error("Failed to load creations", error);
            setSummary(prev => prev ?? { total_jobs: 0, successful_jobs: 0, gallery_cards: 0, gallery_cards_needing_spool: 0, print_time_seconds: 0, material_used_g: 0, successes: [] });
        }
    };

    const fetchCreations = () => Promise.all([cards.reload(), fetchSummary()]);

    useEffect(() => {
        fetchSummary();
    }, []);

    const goToPage = async (target: number) => {
        await cards.goToPage(target);
        revealTop(gallery.current);
    };

    // The job whose suggested print is being joined from its card
    const [accepting, setAccepting] = useState<number | null>(null);

    const handleAcceptSuggestion = async (job: PrintJob) => {
        setAccepting(job.id);
        try {
            await api.acceptPrintSuggestion(job.id);
            await fetchCreations();
        } catch (error) {
            console.error("Failed to add the job to its suggested print", error);
        } finally {
            setAccepting(null);
        }
    };

    // Merges the chosen cards: into the first print chosen, or into a new print
    const handleGroup = async () => {
        const picked = [...chosen.values()];
        const jobIds = picked.flatMap(card => (card.type === 'job' ? [card.job.id] : []));
        const [target, ...otherPrints] = picked.flatMap(card => (card.type === 'print' ? [card.print] : []));
        setGrouping(true);
        setGroupError('');
        try {
            const merged = target
                ? await api.addJobsToPrint(target.id, jobIds, otherPrints.map(p => p.id))
                : await api.createPrint(jobIds);
            stopSelecting();
            await fetchCreations();
            // Opens it straight away, to name it
            setOpenPrint(merged);
            setIsPrintModalOpen(true);
        } catch (error) {
            console.error("Failed to group", error);
            setGroupError("Couldn't group these. Try again.");
        } finally {
            setGrouping(false);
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
            await api.deletePrintJob(deleteTargetId);
            await fetchCreations();
            setIsDeleteModalOpen(false);
        } catch (error) {
            console.error("Failed to delete job", error);
            setDeleteError("Couldn't delete the job. Try again.");
        } finally {
            setDeleting(false);
            if (!deleteError) setDeleteTargetId(null);
        }
    };

    const filters = [
        { value: ALL_VIEW, label: `All (${summary?.gallery_cards ?? 0})` },
        { value: NEEDS_SPOOL_VIEW, label: `Needs Spool (${needingSpool})` },
    ];

    const renderCard = (card: GalleryEntry) => {
        const isChosen = chosen.has(cardKey(card));
        if (card.type === 'print') {
            const { print } = card;
            return (
                <GalleryCard
                    key={cardKey(card)}
                    title={print.name}
                    thumbnail={print.thumbnail}
                    time={shortDate(print.last_started_at)}
                    corner={selecting && <SelectionMark chosen={isChosen} />}
                    badge={print.needs_spool && <NeedsSpool />}
                    tag={<Chip className="text-foreground"><Layers size={12} /> {print.job_count} {print.job_count === 1 ? 'job' : 'jobs'}</Chip>}
                    meta={<span className="flex items-center"><Clock size={13} className="mr-1" /> {formatDuration(print.print_time_seconds)}</span>}
                    cost={print.cost.total_cost}
                    selected={isChosen}
                    onClick={() => openCard(card)}
                />
            );
        }
        const { job } = card;
        return (
            <GalleryCard
                key={cardKey(card)}
                title={jobTitle(job)}
                thumbnail={job.thumbnail}
                time={shortDate(job.started_at)}
                corner={selecting ? <SelectionMark chosen={isChosen} /> : (
                    // Delete button appears on hover
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteClick(job.id);
                        }}
                        className="absolute top-2.5 left-2.5 p-1.5 rounded-full material text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        title="Delete Job"
                        aria-label="Delete Job"
                    >
                        <Trash2 size={14} />
                    </button>
                )}
                badge={job.needs_spool && <NeedsSpool />}
                tag={job.print_suggestion?.print != null && !selecting && (
                    // One tap adds it to the print it looks like part of
                    <button
                        type="button"
                        disabled={accepting === job.id}
                        onClick={(e) => {
                            e.stopPropagation();
                            handleAcceptSuggestion(job);
                        }}
                        title={`Add to ${job.print_suggestion.name}`}
                        className="max-w-full material px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 text-primary hover:bg-primary/10 disabled:opacity-50"
                    >
                        <Plus size={12} className="shrink-0" />
                        <span className="truncate">{job.print_suggestion.name}</span>
                    </button>
                )}
                meta={
                    <>
                        <span className="flex items-center text-success"><CheckCircle size={13} className="mr-1" /> Success</span>
                        <span className="mx-1.5 text-subtle">·</span>
                        <span className="flex items-center"><Clock size={13} className="mr-1" /> {`${Math.round((job.duration_seconds || 0) / 60)}m`}</span>
                    </>
                }
                cost={job.cost?.total_cost}
                selected={isChosen}
                onClick={() => openCard(card)}
            />
        );
    };

    return (
        <div className="space-y-8">
            <PageHeader title="Creations" subtitle="A gallery of your prints." />

            <div ref={gallery} className="space-y-6 scroll-mt-8" style={{ minHeight: fitted?.height }}>
                {/* Toolbar: stays at the top of the screen while the gallery scrolls under it */}
                <div className="sticky top-0 z-20 material -mx-3 px-3 py-2 rounded-xl flex flex-wrap items-center gap-2">
                    {needingSpool > 0 && (
                        <SegmentedControl
                            segments={filters}
                            value={showNeedsSpoolOnly ? NEEDS_SPOOL_VIEW : ALL_VIEW}
                            onChange={value => setView(value as View)}
                        />
                    )}
                    <SearchField value={searchInput} onChange={setSearchInput} label="Search creations" className="flex-1 min-w-32 md:max-w-64" />
                    <div className="ml-auto flex items-center gap-2">
                        {(selecting || cards.count > 1) && (
                            <Button variant="ghost" onClick={selecting ? stopSelecting : () => setSelecting(true)}>
                                {selecting ? 'Done' : 'Select'}
                            </Button>
                        )}
                        {!selecting && (
                            <Button onClick={() => setIsModalOpen(true)} aria-label="Log Job" title="Log a job by hand">
                                <Plus /><span className="hidden sm:inline">Log Job</span>
                            </Button>
                        )}
                    </div>
                </div>

                {/* Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                    {!cards.loaded ? (
                        <div className="col-span-full p-12 text-center text-muted-foreground">Loading gallery…</div>
                    ) : cards.items.length > 0 ? cards.items.map(renderCard) : (
                        <div className="col-span-full py-16 px-6 text-center bg-card rounded-2xl shadow-card">
                            <div className="max-w-md mx-auto">
                                {search ? (
                                    <h3 className="text-lg font-semibold text-foreground">Nothing matches “{search}”</h3>
                                ) : (
                                    <>
                                        <h3 className="text-lg font-semibold text-foreground">No creations yet</h3>
                                        <p className="text-muted-foreground mt-1">Sync a printer or log a job to start your gallery.</p>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <Pager
                page={cards.page}
                totalPages={cards.totalPages}
                disabled={cards.loading}
                onChange={goToPage}
                above={selecting && (
                    // What to do with the chosen cards, kept in view while scrolling
                    <div className={cn('material shadow-raised rounded-full flex items-center gap-3 pr-1.5 py-1.5', chosen.size ? 'pl-2' : 'pl-5')}>
                        {/* What's chosen, on this page or others */}
                        {chosen.size > 0 && (
                            <div className="flex -space-x-2">
                                {[...chosen.values()].slice(0, CHOSEN_THUMBS).map(card => <ChosenThumb key={cardKey(card)} card={card} />)}
                            </div>
                        )}
                        <span className="text-sm font-medium text-muted-foreground tabular-nums whitespace-nowrap">
                            {groupError
                                ? <span className="text-destructive">{groupError}</span>
                                : chosen.size === 0 ? 'Choose what made one print' : `${chosen.size} selected`}
                        </span>
                        <Button className="rounded-full" disabled={chosen.size < 2 || grouping} onClick={handleGroup}>
                            <Layers /> Group as One Print
                        </Button>
                    </div>
                )}
            />

            <AddCreationModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onCreationAdded={fetchCreations}
            />

            <ConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Delete Job"
                message="This job is removed from your gallery and your diary. This can't be undone."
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

            <PrintDetailsModal
                isOpen={isPrintModalOpen}
                onClose={() => setIsPrintModalOpen(false)}
                print={openPrint}
                onChange={async (changed) => {
                    if (changed) setOpenPrint(changed);
                    await fetchCreations();
                }}
            />
        </div>
    );
};

export default Creations;
