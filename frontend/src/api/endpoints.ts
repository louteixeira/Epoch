import client from './client';

export interface Printer {
    id: number;
    name: string;
    brand: string;
    model: string;
    photo: string | null;
    moonraker_host: string;
    moonraker_port: number;
    camera_url: string; // typed in Settings when Epoch can't find the camera itself
    mounted_spool: number | null;
    power_rating_watts: number;
    electricity_cost_per_kwh: number;
    last_synced_at: string | null; // when its history was last imported
}

export interface Material {
    code: string;
    label: string;
    density: number;
}

export interface Spool {
    id: number;
    material: string;
    color_hex: string;
    color_name: string;
    brand: string;
    weight_initial_g: number;
    weight_remaining_g: number;
    price: string | null;
    is_active: boolean;
    archived_at: string | null;
}

// What a printer is doing now; only connected is sent when it can't be reached
export interface PrinterLive {
    connected: boolean;
    state?: 'standby' | 'printing' | 'paused' | 'complete' | 'cancelled' | 'error';
    filename?: string;
    progress?: number; // 0 to 1
    layer?: number | null;
    total_layers?: number | null;
    elapsed_seconds?: number;
    remaining_seconds?: number | null;
}

// How to watch a printer's camera: an MJPEG stream, or Creality's WebRTC service
export interface PrinterCamera {
    kind: 'mjpeg' | 'creality' | null;
    url: string | null;
    // How it was found: typed in Settings, listed by Moonraker, or probed on the printer
    source?: 'typed' | 'moonraker' | 'found' | null;
}

// Settings of the whole installation, the same for everyone (Settings → Currency)
export interface SiteSettings {
    currency: string;
}

// An optional part of Epoch an admin can switch off in Settings (backend/modules)
export interface Module {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
}

// A filament slot of a printer: what the printer reports is loaded, and the spool it's linked to
export interface PrinterSlot {
    code: string;
    material: string | null;
    color: string | null;
    spool: number | null;
    // Unlinked: the spool to link; linked: the one it was most likely swapped for
    suggested_spool: number | null;
    // The linked spool is about used up, so it may already have been replaced
    probably_ran_out: boolean;
}

// A spool in a slot was replaced: now, or (since_job) just before that print
export interface SpoolSwap {
    spool: number;
    ran_out: boolean;
    code?: string;
    old_spool?: number;
    since_job?: number;
}

// One filament of a print. Without a spool, only what the G-code said is known
export interface PrintJobSpoolItem {
    id: number;
    spool: number | null;
    spool_name: string | null;
    spool_material: string | null;
    spool_color_hex: string | null;
    spool_brand: string | null;
    slicer_material: string;
    slicer_color: string;
    material_used_g: number;
    suggested_spool: number | null; // without a spool: the one that matches best now
    slot: string | null; // the printer slot its spool was in when the print ran
}

export interface PrintJob {
    id: number;
    print_name: string;
    filename: string;
    moonraker_job_id: string | null;
    printer: number;
    spools?: PrintJobSpoolItem[];
    started_at: string;
    ended_at: string | null;
    status: 'success' | 'failed' | 'cancelled' | 'printing';
    duration_seconds: number | null;
    material_used_g: number | null;
    rating: number | null; // 1 (👎) to 5 (👍); null until the user says how it came out
    notes: string | null;
    printer_name?: string;
    spool_name?: string;
    spool_material?: string;
    spool_color_hex?: string;
    needs_spool?: boolean;
    thumbnail?: string | null; // the slicer's preview picture
    cost?: CostBreakdown;
    print: number | null; // the print this job is part of
    print_title: string | null;
    // For a job in no print: the print it looks like part of, or a new one with
    // the other jobs it looks related to (print is then null)
    print_suggestion: { print: number | null; name: string; other_jobs: number } | null;
}

// One printed thing, made by one or more jobs; its totals count every job, failed ones too
export interface Print {
    id: number;
    name: string;
    description: string | null;
    job_count: number;
    successful_jobs: number;
    print_time_seconds: number;
    material_used_g: number;
    cost: CostBreakdown;
    thumbnail: string | null;
    first_started_at: string | null;
    last_started_at: string | null;
    needs_spool: boolean; // one of its successful jobs has filament without a spool
}

// One page of a list, as the server pages it
export interface Page<T> {
    count: number;
    page: number;
    total_pages: number;
    results: T[];
}

export type PrintJobPage = Page<PrintJob>;

// A card in the Creations gallery: a print, or a job that's in no print
export type GalleryCard = { type: 'print'; print: Print } | { type: 'job'; job: PrintJob };

export interface PrintJobFilters {
    outcome?: 'SUCCESS';
    needs_spool?: boolean;
    needs_verdict?: boolean; // finished in the last days, not judged yet
}

// A rating that says how a print came out
export const THUMBS_UP = 5;
export const THUMBS_DOWN = 1;

// Jobs, failures and what they lost, over some span
export interface FailureCounts {
    jobs: number;
    failed: number;
    lost_cost: number;
    lost_g: number;
}

// What failed prints cost, from /api/print-jobs/failures/. A failure is a print the
// printer stopped, or one it called done that the user gave a 👎
export interface FailureStats {
    totals: FailureCounts & { print_time_seconds: number; material_used_g: number }; // all time
    months: (FailureCounts & { month: string })[]; // the last 12, '2025-12', oldest first
    by_material: { name: string; jobs: number; failed: number }[]; // busiest first
    by_printer: { id: number; name: string; jobs: number; failed: number }[];
    recent_failures: {
        id: number;
        title: string;
        started_at: string;
        outcome: 'SUCCESS' | 'FAILURE' | 'ABORTED';
        rating: number | null;
        notes: string | null;
        printer_name: string | null;
        lost_cost: number;
        lost_g: number;
    }[];
}

// Totals over every print, and the successful ones in order for the usage chart
export interface PrintJobSummary {
    total_jobs: number;
    successful_jobs: number;
    gallery_cards: number; // the Creations gallery's cards
    gallery_cards_needing_spool: number;
    print_time_seconds: number;
    material_used_g: number;
    successes: { started_at: string; material_used_g: number }[];
}

export interface CostBreakdown {
    filament_cost: number;
    electricity_cost: number;
    total_cost: number;
}

export interface EstimateSlot {
    slot: number;
    type: string | null;
    color: string | null;
    spool: number | null;
    spool_name: string | null;
    spool_material: string | null;
    spool_color_hex: string | null;
    spool_remaining_g: number | null;
    spool_has_price: boolean;
}

export interface EstimateShortage {
    spool: number;
    spool_name: string;
    needed_g: number;
    remaining_g: number;
}

export interface EstimateUsage {
    print_time_seconds: number | null;
    grams: number;
    cost: CostBreakdown;
    shortages: EstimateShortage[];
}

export interface EstimatePlate extends EstimateUsage {
    index: number;
    filaments: { slot: number; grams: number }[];
}

// What the estimator accepts, from /api/estimates/upload_rules/
export interface UploadRules {
    extensions: string[];
    max_mb: number;
    gcode_extensions: string[];
    gcode_head_bytes: number;
    gcode_tail_bytes: number;
}

// What a shape estimate leaves out
export type EstimateNote = 'supports' | 'purge' | 'painted' | 'cutouts' | 'stl_defaults';

export interface Estimate {
    id: number;
    original_name: string;
    printer: number | null;
    printer_name?: string;
    source: 'METADATA' | 'GEOMETRY' | 'MAKERWORLD' | 'SLICED';
    notes: EstimateNote[];
    assignments: Record<string, number>;
    created_at: string;
    // The model it was made from is still kept, so the Slicing module can slice it
    has_model: boolean;
    slots: EstimateSlot[];
    plates: EstimatePlate[];
    total: EstimateUsage;
}

// A model the user means to print, from /api/planned-prints/
export interface PlannedPrint {
    id: number;
    name: string;
    url: string;
    designer: string;
    image: string | null;
    estimate: Estimate | null;
    position: number;
    created_at: string;
    printed_at: string | null;
    // A synced job since it was added that looks like this model
    printed_suggestion: { job: number; name: string; started_at: string } | null;
    // Only when just added: why its details couldn't be read
    warning?: string | null;
}

// How a printer slices, read from one of its prints (Slicing module)
export interface SlicingProfile {
    printer: number;
    source_filename: string;
    updated_at: string;
    printer_profile: string | null;
    process: string | null;
    filament: string | null;
}

export interface SlicingSetup {
    orca_path: string;
    orca_found: string | null;
    orca_version: string | null;
    profiles: SlicingProfile[];
}

export const api = {
    getPrinters: async () => {
        const response = await client.get<Printer[]>('/printers/');
        return response.data;
    },
    discoverPrinters: async () => {
        const response = await client.get<{ printers: any[] }>('/discover-printers/');
        return response.data;
    },
    createPrinter: async (printerData: any) => {
        const response = await client.post<Printer>('/printers/', printerData);
        return response.data;
    },
    updatePrinter: async (id: number, printerData: any) => {
        const response = await client.put<Printer>(`/printers/${id}/`, printerData);
        return response.data;
    },
    deletePrinter: async (id: number) => {
        await client.delete(`/printers/${id}/`);
    },
    testPrinterConnection: async (id: number) => {
        const response = await client.post<{ status: string; message: string }>(`/printers/${id}/test_connection/`);
        return response.data;
    },
    syncPrinterHistory: async (id: number) => {
        const response = await client.post<{ status: string; imported_count: number; message: string }>(`/printers/${id}/sync_history/`);
        return response.data;
    },
    getPrinterSlots: async (id: number) => {
        const response = await client.get<{ connected: boolean; slots: PrinterSlot[] }>(`/printers/${id}/slots/`);
        return response.data;
    },
    setPrinterSlot: async (id: number, code: string, spool: number | null) => {
        const response = await client.put<{ connected: boolean; slots: PrinterSlot[] }>(`/printers/${id}/slots/`, { code, spool });
        return response.data;
    },
    swapSpool: async (printerId: number, swap: SpoolSwap) => {
        await client.post(`/printers/${printerId}/swap_spool/`, swap);
    },
    getPrinterLive: async (id: number) => {
        const response = await client.get<PrinterLive>(`/printers/${id}/live/`);
        return response.data;
    },
    getSiteSettings: async () => {
        const response = await client.get<SiteSettings>('/settings/');
        return response.data;
    },
    setSiteSettings: async (settings: Partial<SiteSettings>) => {
        const response = await client.patch<SiteSettings>('/settings/', settings);
        return response.data;
    },
    getModules: async () => {
        const response = await client.get<Module[]>('/modules/');
        return response.data;
    },
    setModule: async (id: string, enabled: boolean) => {
        const response = await client.patch<Module[]>('/modules/', { id, enabled });
        return response.data;
    },
    getPrinterCamera: async (id: number) => {
        const response = await client.get<PrinterCamera>(`/printers/${id}/camera/`);
        return response.data;
    },
    // Passes the page's WebRTC offer to the printer's camera and returns its answer
    sendCameraOffer: async (id: number, url: string, sdp: string) => {
        const response = await client.post<{ sdp: string }>(`/printers/${id}/camera/offer/`, { url, sdp });
        return response.data.sdp;
    },
    getMaterials: async () => {
        const response = await client.get<Material[]>('/materials/');
        return response.data;
    },
    // Spools in the inventory; archived ones are only listed when asked for
    getSpools: async (archived = false) => {
        const response = await client.get<Spool[]>('/spools/', { params: archived ? { archived: 1 } : undefined });
        return response.data;
    },
    restoreSpool: async (id: number) => {
        const response = await client.post<Spool>(`/spools/${id}/restore/`);
        return response.data;
    },
    createSpool: async (spoolData: any) => {
        const response = await client.post<Spool>('/spools/', spoolData);
        return response.data;
    },
    // One page of prints, newest first. A page past the end comes back as the last one
    getPrintJobsPage: async (page: number, pageSize: number, filters: PrintJobFilters = {}) => {
        const response = await client.get<PrintJobPage>('/print-jobs/', {
            params: {
                page, page_size: pageSize, outcome: filters.outcome,
                needs_spool: filters.needs_spool ? 1 : undefined,
                needs_verdict: filters.needs_verdict ? 1 : undefined,
            },
        });
        return response.data;
    },
    getPrintJobSummary: async () => {
        const response = await client.get<PrintJobSummary>('/print-jobs/summary/');
        return response.data;
    },
    getFailureStats: async () => {
        const response = await client.get<FailureStats>('/print-jobs/failures/');
        return response.data;
    },
    // One page of the Creations gallery, the most recently printed first;
    // search keeps the cards whose name has every word of it
    getGalleryPage: async (page: number, pageSize: number, needsSpool = false, search = '') => {
        const response = await client.get<Page<GalleryCard>>('/print-jobs/gallery/', {
            params: { page, page_size: pageSize, needs_spool: needsSpool ? 1 : undefined, search: search || undefined },
        });
        return response.data;
    },
    getPrintJobs: async () => {
        const response = await client.get<any[]>('/print-jobs/');
        return response.data;
    },
    createPrintJob: async (jobData: any) => {
        const response = await client.post<PrintJob>('/print-jobs/', jobData);
        return response.data;
    },
    getPrintJob: async (id: number) => {
        const response = await client.get<PrintJob>(`/print-jobs/${id}/`);
        return response.data;
    },
    // Prints, the most recently printed first
    getPrints: async () => {
        const response = await client.get<Print[]>('/prints/');
        return response.data;
    },
    // A print, or null when it's gone (its last job was taken out)
    getPrint: async (id: number) => {
        const response = await client.get<Print>(`/prints/${id}/`, { validateStatus: s => s === 200 || s === 404 });
        return response.status === 404 ? null : response.data;
    },
    // The jobs that make a print, newest first
    getJobsOfPrint: async (id: number) => {
        const response = await client.get<PrintJob[]>('/print-jobs/', { params: { print: id } });
        return response.data;
    },
    // Groups jobs into a new print, named after the first of them unless given a name
    createPrint: async (jobIds: number[], name?: string) => {
        const response = await client.post<Print>('/prints/', { job_ids: jobIds, name });
        return response.data;
    },
    renamePrint: async (id: number, name: string) => {
        const response = await client.patch<Print>(`/prints/${id}/`, { name });
        return response.data;
    },
    // Adds jobs to a print; the jobs of the prints named merge in, and those prints go
    addJobsToPrint: async (id: number, jobIds: number[], printIds: number[] = []) => {
        const response = await client.post<Print>(`/prints/${id}/add_jobs/`, { job_ids: jobIds, print_ids: printIds });
        return response.data;
    },
    // Taking out the last job ungroups the print, which then comes back as null
    removeJobsFromPrint: async (id: number, jobIds: number[]) => {
        const response = await client.post<Print | null>(`/prints/${id}/remove_jobs/`, { job_ids: jobIds });
        return response.data;
    },
    // The jobs stay, on their own
    ungroupPrint: async (id: number) => {
        await client.delete(`/prints/${id}/`);
    },
    // Groups a job as its print_suggestion says
    acceptPrintSuggestion: async (jobId: number) => {
        const response = await client.post<PrintJob>(`/print-jobs/${jobId}/accept_print_suggestion/`);
        return response.data;
    },
    // Stops suggesting a print for the job
    dismissPrintSuggestion: async (jobId: number) => {
        const response = await client.post<PrintJob>(`/print-jobs/${jobId}/dismiss_print_suggestion/`);
        return response.data;
    },
    deleteSpool: async (id: number) => {
        await client.delete(`/spools/${id}/`);
    },
    deletePrintJob: async (id: number) => {
        await client.delete(`/print-jobs/${id}/`);
    },
    updatePrintJob: async (id: number, jobData: Partial<PrintJob>) => {
        const response = await client.patch<PrintJob>(`/print-jobs/${id}/`, jobData);
        return response.data;
    },
    detectSpoolFromGcode: async (id: number) => {
        const response = await client.post<{ status: string; message: string; job: PrintJob }>(`/print-jobs/${id}/detect_spool/`);
        return response.data;
    },
    managePrintJobSpools: async (id: number, data: { action: 'add' | 'remove' | 'update_weight'; spool_id?: number; item_id?: number; material_used_g?: number }) => {
        const response = await client.post<{ status: string; job: PrintJob }>(`/print-jobs/${id}/manage_spools/`, data);
        return response.data;
    },
    // Replaces a print's filament list with the one edited in the details dialog
    savePrintJobSpools: async (id: number, spools: { item_id: number; spool_id: number | null; material_used_g: number }[]) => {
        const response = await client.post<{ status: string; job: PrintJob }>(`/print-jobs/${id}/manage_spools/`, { action: 'sync', spools });
        return response.data;
    },
    getEstimates: async () => {
        const response = await client.get<Estimate[]>('/estimates/');
        return response.data;
    },
    createEstimate: async (file: Blob, filename: string, printerId: number | null, onProgress?: (percent: number) => void) => {
        const form = new FormData();
        form.append('file', file, filename);
        if (printerId !== null) form.append('printer', String(printerId));
        // The client defaults to JSON, which would make axios serialize the form
        const response = await client.post<Estimate>('/estimates/', form, {
            headers: { 'Content-Type': 'multipart/form-data' },
            onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
        });
        return response.data;
    },
    updateEstimate: async (id: number, data: { printer?: number | null; assignments?: Record<string, number | null> }) => {
        const response = await client.patch<Estimate>(`/estimates/${id}/`, data);
        return response.data;
    },
    getUploadRules: async () => {
        const response = await client.get<UploadRules>('/estimates/upload_rules/');
        return response.data;
    },
    deleteEstimate: async (id: number) => {
        await client.delete(`/estimates/${id}/`);
    },
    getPlannedPrints: async (printed = false) => {
        const response = await client.get<PlannedPrint[]>('/planned-prints/', { params: printed ? { printed: 1 } : {} });
        return response.data;
    },
    // A link (a MakerWorld one is read for its details) or just a name
    createPlannedPrint: async (text: string) => {
        const response = await client.post<PlannedPrint>('/planned-prints/', { url: text });
        return response.data;
    },
    // Puts a file's estimate, checked first, on the list
    planEstimate: async (estimateId: number) => {
        const response = await client.post<PlannedPrint>('/planned-prints/', { estimate: estimateId });
        return response.data;
    },
    getSlicingSetup: async () => {
        const response = await client.get<SlicingSetup>('/slicing/');
        return response.data;
    },
    setOrcaPath: async (orca_path: string) => {
        const response = await client.patch<SlicingSetup>('/slicing/', { orca_path });
        return response.data;
    },
    learnSlicingProfile: async (printerId: number) => {
        const response = await client.post<SlicingProfile>(`/printers/${printerId}/slicing-profile/`);
        return response.data;
    },
    // Replaces the estimate with one sliced by OrcaSlicer; a To Print card keeps its place
    sliceEstimate: async (id: number) => {
        const response = await client.post<Estimate>(`/estimates/${id}/slice/`, undefined, { timeout: 0 });
        return response.data;
    },
    getEstimate: async (id: number) => {
        const response = await client.get<Estimate>(`/estimates/${id}/`);
        return response.data;
    },
    renamePlannedPrint: async (id: number, name: string) => {
        const response = await client.patch<PlannedPrint>(`/planned-prints/${id}/`, { name });
        return response.data;
    },
    deletePlannedPrint: async (id: number) => {
        await client.delete(`/planned-prints/${id}/`);
    },
    plannedPrintAction: async (id: number, action: 'move_to_top' | 'mark_printed' | 'requeue' | 'dismiss_printed_suggestion', job?: number) => {
        const response = await client.post<PlannedPrint>(`/planned-prints/${id}/${action}/`, job ? { job } : {});
        return response.data;
    },
    estimatePlannedPrint: async (id: number, file: Blob, filename: string) => {
        const form = new FormData();
        form.append('file', file, filename);
        const response = await client.post<PlannedPrint>(`/planned-prints/${id}/estimate/`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return response.data;
    }
};

