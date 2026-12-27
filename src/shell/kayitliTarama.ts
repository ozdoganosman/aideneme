import type { SavedScreen } from '../core/screen/share';

export const SAVED_KEY = 'screener.saved';

/** Tarayıcıda kaydedilmiş taramalar (yalnızca bu tarayıcıda duruyor). */
export function loadSaved(): SavedScreen[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedScreen[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
