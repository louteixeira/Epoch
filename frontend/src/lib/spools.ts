import type { PrinterSlot, Spool } from '../api/endpoints';

// Below this share left, a spool counts as running low
export const LOW_SPOOL_PERCENT = 20;

export const remainingPercent = (remaining: number, initial: number) =>
    Math.min(100, Math.max(0, (remaining / initial) * 100));

export const isRunningLow = (spool: Spool) =>
    remainingPercent(spool.weight_remaining_g, spool.weight_initial_g) < LOW_SPOOL_PERCENT;

// 'Terracotta PLA'
export const spoolLabel = (spool: Spool) => `${spool.color_name} ${spool.material}`;

// Why a slot's link may be out of date, going by what the printer reports, or null when it looks right
export const slotMismatch = (slot: PrinterSlot, linked: Spool | undefined, connected: boolean) => {
    if (!connected || !linked) return null;
    if (!slot.material) return 'The printer reports this slot as empty.';
    if (slot.material.toUpperCase() !== linked.material.toUpperCase()) return `The printer reports ${slot.material} in this slot.`;
    return null;
};
