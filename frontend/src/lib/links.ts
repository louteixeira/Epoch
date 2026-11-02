// Links into the app. It has no router, so the hash picks the page, optionally with one
// argument: #estimator, #estimator/12 to open that estimate, #creations/needs-spool.
// The widget and the installed app use these.
export const appLink = (tab: string, arg?: number | string) => `#${tab}${arg ? `/${arg}` : ''}`;

export const readLink = (hash: string) => {
    const [tab, arg] = hash.replace(/^#/, '').split('/');
    return tab ? { tab, arg: arg || null } : null;
};

// Creations showing only the prints with filament that has no spool
export const NEEDS_SPOOL_VIEW = 'needs-spool';
