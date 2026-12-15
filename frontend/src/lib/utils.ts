import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatDuration(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs / 1000));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export function formatOffset(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs / 1000));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Codes never contain I, L, O or U (backend JOIN_CODE_ALPHABET), so a letter typed
 * from the projector that looks like a digit can only mean that digit.
 */
const JOIN_CODE_LOOKALIKES: Record<string, string> = { O: "0", I: "1", L: "1" };

export function normalizeJoinCode(input: string): string {
  // Other letters are kept as typed; the API decides whether the code exists.
  return input
    .toUpperCase()
    .replace(/[OIL]/g, (letter) => JOIN_CODE_LOOKALIKES[letter] ?? letter)
    .replace(/[^0-9A-Z]/g, "")
    .slice(0, 6);
}

export function isJoinCodeComplete(input: string): boolean {
  return /^[0-9A-Z]{6}$/.test(normalizeJoinCode(input));
}

export function safeJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
