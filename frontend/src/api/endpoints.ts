import client from './client';

export interface Printer {
    id: number;
    name: string;
    make: string;
    model: string;
    photo: string | null;
    is_active: boolean;
    created_at: string;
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
    purchased_at: string | null;
    is_active: boolean;
}

export interface PrintJob {
    id: number;
    print_name: string;
    printer: number;
    started_at: string;
    ended_at: string | null;
    status: 'success' | 'failed' | 'cancelled' | 'printing';
    duration_seconds: number | null;
    material_used_g: number | null;
}

export const api = {
    getPrinters: async () => {
        const response = await client.get<Printer[]>('/printers/');
        return response.data;
    },
    getSpools: async () => {
        const response = await client.get<Spool[]>('/spools/');
        return response.data;
    },
    getPrintJobs: async () => {
        const response = await client.get<any[]>('/print-jobs/');
        return response.data;
    },
    getPrints: async () => {
        const response = await client.get<any[]>('/prints/');
        return response.data;
    }
};
