export interface Spool {
    id: number;
    brand?: string;
    material: 'PLA' | 'PLA+' | 'PETG' | 'ABS' | 'ASA' | 'TPU' | 'NYLON' | 'PC' | 'OTHER';
    color_name: string;
    color_hex: string;
    initial_weight_grams: number;
    used_weight_grams: number;
    remaining_weight: number; // ReadOnly field from serializer
    is_active: boolean;
}

export interface PrintJob {
    id: number;
    spool: number;
    filename: string;
    grams_used: number;
    date_added: string;
}

export interface TareWeight {
    id: number;
    brand: string;
    spool_type: string;
    empty_weight_grams: number;
}
