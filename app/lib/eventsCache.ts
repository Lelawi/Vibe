import { berlinToday } from './berlinDate';
import { getLargeCacheEntry, setLargeCache } from './largeCache';

// Gemeinsamer Cache der kompletten Eventliste für Liste UND Karte.
//
// Die Liste (~7.500 Events, ~5 MB) wurde bei jedem Öffnen neu geladen, die
// Karte holte dieselben Events noch einmal. Das Supabase-Kontingent (5 GB
// Datenverkehr/Monat, alle Projekte zusammen) war im Dezember 2026
// aufgebraucht und der Zugang gesperrt. Die Collectoren schreiben nur einmal
// täglich — ein paar Stunden alter Stand ist daher praktisch aktuell.
// "Aktualisieren" in den Einstellungen lädt weiterhin sofort neu.
const DISK_CACHE_KEY = 'vibe:events_cache_v1';
const FRESH_MS = 6 * 60 * 60 * 1000;
// IndexedDB antwortet auf iOS Safari vereinzelt gar nicht. Dann lieber neu
// laden als ewig warten.
const READ_TIMEOUT_MS = 1500;

export type CachedEvents<T> = { savedAt: number; value: T[] };

// Nur am selben Berliner Kalendertag frisch: sonst ständen morgens noch die
// Events von gestern in der Liste.
export function isFresh(savedAt: number): boolean {
  const age = Date.now() - savedAt;
  return age >= 0 && age < FRESH_MS && berlinToday(-age / 86_400_000) === berlinToday();
}

export async function readEventsCache<T>(): Promise<CachedEvents<T> | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), READ_TIMEOUT_MS));
  const entry = await Promise.race([getLargeCacheEntry<T[]>(DISK_CACHE_KEY), timeout]);
  return entry && Array.isArray(entry.value) ? entry : null;
}

export function writeEventsCache(events: unknown[]) {
  void setLargeCache(DISK_CACHE_KEY, events);
}
