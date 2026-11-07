import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const TIME_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]];

// '3 hours ago', 'yesterday'
export const timeAgo = (date: string | number) => {
  const seconds = (Date.now() - new Date(date).getTime()) / 1000;
  const unit = TIME_UNITS.find(([, size]) => seconds >= size);
  if (!unit) return 'just now';
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-Math.floor(seconds / unit[1]), unit[0]);
};

// Swatch for filament whose colour isn't known
export const UNKNOWN_COLOR = '#9CA3AF';

// A cost as the app shows it: '€2.40'
export const formatEuros = (amount: number) => `€${amount.toFixed(2)}`;

// Filament as a slicer describes it: 'PLA #56DF3D'
export const filamentName = (material: string, color: string) => [material, color].filter(Boolean).join(' ');

// Scrolls back to the top of a list only when it has gone off the top of the screen,
// so turning a page that's already in view moves nothing
export const revealTop = (list: HTMLElement | null) => {
  const screenTop = list?.closest('main')?.getBoundingClientRect().top ?? 0;
  if (list && list.getBoundingClientRect().top < screenTop) list.scrollIntoView();
};
