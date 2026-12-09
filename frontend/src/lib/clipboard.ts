/**
 * Copies text to the clipboard. Resolves to `false` instead of throwing when the
 * Clipboard API is missing (insecure context) or the browser denies permission,
 * so callers can show a manual-copy fallback.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
