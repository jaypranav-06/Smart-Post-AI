import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

// Join CSS classes
// Joins Tailwind class names into one string.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
