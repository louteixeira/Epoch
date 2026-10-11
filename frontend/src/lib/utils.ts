import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Swatch for filament whose colour isn't known
export const UNKNOWN_COLOR = '#9CA3AF';

// Filament as a slicer describes it: 'PLA #56DF3D'
export const filamentName = (material: string, color: string) => [material, color].filter(Boolean).join(' ');
