import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Swatch for filament whose colour isn't known
export const UNKNOWN_COLOR = '#9CA3AF';

// Filament as a slicer describes it: 'PLA #56DF3D'
export const filamentName = (material: string, color: string) => [material, color].filter(Boolean).join(' ');

// Scrolls back to the top of a list only when it has gone off the top of the screen,
// so turning a page that's already in view moves nothing
export const revealTop = (list: HTMLElement | null) => {
  const screenTop = list?.closest('main')?.getBoundingClientRect().top ?? 0;
  if (list && list.getBoundingClientRect().top < screenTop) list.scrollIntoView();
};
