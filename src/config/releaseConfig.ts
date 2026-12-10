export const RELEASE_VERSION = "1.0.6";
export const DEFAULT_UPDATE_FEED_URL = "https://github.com/AAAAAArtem/combat-sortie-updates";

export function isUsableUpdateFeedUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) return false;
  if (
    lower.includes('updates.example.com') ||
    lower.startsWith('http://localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('http://127.0.0.1') ||
    lower.startsWith('https://127.0.0.1')
  ) {
    return false;
  }
  return true;
}
