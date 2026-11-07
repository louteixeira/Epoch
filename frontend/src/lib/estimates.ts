import { isAxiosError } from 'axios';
import type { UploadRules } from '../api/endpoints';

// Slicers write their estimates at the start and end of G-code; the moves in
// between can be 100+ MB, so only the two ends are sent. The server says which
// ranges it reads, so nothing it needs is dropped; without its rules the whole
// file goes up.
export const trimGcode = (file: File, rules: UploadRules | null): Blob => {
    if (!rules) return file;
    const { gcode_extensions, gcode_head_bytes: head, gcode_tail_bytes: tail } = rules;
    const isGcode = gcode_extensions.some(ext => file.name.toLowerCase().endsWith(ext));
    if (!isGcode || file.size <= head + tail) return file;
    return new Blob([file.slice(0, head), '\n', file.slice(file.size - tail)]);
};

// Why a file can't be uploaded, going by the server's rules, or null when it can
export const uploadProblem = (upload: Blob, rules: UploadRules | null) =>
    rules && upload.size > rules.max_mb * 1024 * 1024 ? `Files up to ${rules.max_mb} MB are supported.` : null;

export const formatDuration = (seconds: number | null) => {
    if (!seconds) return '—';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};

export const errorMessage = (err: unknown, fallback: string) => {
    const detail = isAxiosError(err) ? err.response?.data?.detail : undefined;
    return typeof detail === 'string' ? detail : fallback;
};
