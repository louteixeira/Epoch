// The installed app (shell/) shows this UI in its own windows and gives it a few
// commands. In a browser there's no shell, and these fall back or report nothing.
interface Shell {
    core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> };
}

const shell = (window as { __TAURI__?: Shell }).__TAURI__;

export const inApp = Boolean(shell);

// Brings up the main window at a link from lib/links.ts (or as it was, with none)
export const openInApp = (hash = '') => {
    if (shell) shell.core.invoke('open_main', { hash }).catch(console.error);
    else window.location.assign(`/${hash}`);
};

// A file in the Downloads folder; modified_ms is when it was last written
export interface Download {
    name: string;
    modified_ms: number;
    size: number;
}

// The newest file in Downloads with one of these extensions, or null (always, in a browser)
export const latestDownload = async (extensions: string[]) =>
    shell ? shell.core.invoke<Download | null>('latest_download', { extensions }) : null;

export const readDownload = async (download: Download, extensions: string[]) => {
    if (!shell) throw new Error('Downloads can only be read in the app.');
    const bytes = await shell.core.invoke<ArrayBuffer>('read_download', { name: download.name, extensions });
    return new File([bytes], download.name, { lastModified: download.modified_ms });
};
