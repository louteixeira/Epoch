import client from './client';

export interface Printer {
    id: number;
    name: string;
    brand: string;
    model: string;
    photo: string | null;
    moonraker_host: string;
    moonraker_port: number;
    mounted_spool: number | null;
    power_rating_watts: number;
    electricity_cost_per_kwh: number;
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
}

export interface PrintJobSpoolItem {
    id: number;
    spool: number;
    spool_name: string;
    spool_material: string;
    spool_color_hex: string;
    spool_brand: string;
    material_used_g: number;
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
    printer_name?: string;
    spool_name?: string;
    spool_material?: string;
    spool_color_hex?: string;
    cost?: {
        filament_cost: number;
        electricity_cost: number;
        total_cost: number;
    };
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
    getSpools: async () => {
        const response = await client.get<Spool[]>('/spools/');
        return response.data;
    },
    createSpool: async (spoolData: any) => {
        const response = await client.post<Spool>('/spools/', spoolData);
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
    getPrints: async () => {
        const response = await client.get<any[]>('/prints/');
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
    }
};

