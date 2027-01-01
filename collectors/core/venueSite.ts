// Gemeinsames für Quellen, die direkt die Webseite eines Hauses lesen
// (feierwerk, muffatwerk, pasinger_fabrik, eventfabrik). Lesen (collect) und
// Speichern (saveEvents) sind getrennt, damit sich eine Quelle ohne Datenbank
// prüfen lässt.
import { createClient } from '@supabase/supabase-js';
import * as cheerio from 'cheerio';
import { getCoordinates } from './geocode';
import { berlinToday } from './timezone';
import { dedupeBySourceId } from './scrape';

// Ehrliche Kennung statt Browser-Tarnung: Die Häuser sollen sehen, wer fragt.
const USER_AGENT = 'VibeApp-EventAggregator/1.0 (nicht-kommerzieller München Event-Aggregator)';

export interface VenueEvent {
  source_id: string;
  title: string;
  description: string | null;
  category: string;
  start_date: string;
  start_time: string | null;
  end_date: string | null;
  location_name: string;
  address: string | null;
  organizer: string | null;
  source_url: string;
  image_url: string | null;
  price_info: string | null;
  sold_out: boolean | null;
}

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Wirft bei jeder Fehlantwort: eine gesperrte Seite soll als Fehler im
// Laufbericht stehen und nicht als "0 Termine" durchgehen (so fiel die Sperre
// von in-muenchen.de ab 2026-12-16 zwei Wochen nicht auf).
export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'de-DE,de;q=0.9' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
  return res.text();
}

export const squish = (text: string) => text.replace(/\s+/g, ' ').trim();
export const htmlToText = (html: string) => squish(cheerio.load(`<div>${html}</div>`).text());

export async function saveEvents(name: string, events: VenueEvent[]): Promise<void> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) { console.log(`[${name}] missing supabase envs — skipping`); return; }
  if (events.length === 0) { console.log(`[${name}] keine Termine gefunden`); return; }
  const supabase = createClient(supabaseUrl, supabaseKey);

  // Laufende Ausstellungen: Startdatum nicht täglich weiterschieben.
  const today = berlinToday();
  const runningIds = events.filter((e) => e.end_date).map((e) => e.source_id);
  const knownStart = new Map<string, string>();
  if (runningIds.length > 0) {
    const { data } = await supabase.from('events').select('source_id,start_date').in('source_id', runningIds);
    for (const row of data ?? []) knownStart.set(row.source_id as string, row.start_date as string);
  }

  const rows = [];
  for (const event of dedupeBySourceId(events)) {
    const known = knownStart.get(event.source_id);
    const coords = await getCoordinates(supabase, event.location_name, event.address, 'München');
    rows.push({
      ...event,
      start_date: known && known <= today && known < event.start_date ? known : event.start_date,
      subcategory: null,
      city: 'München',
      latitude: coords?.latitude ?? null,
      longitude: coords?.longitude ?? null,
    });
  }
  const { error } = await supabase.from('events').upsert(rows, { onConflict: 'source_id' });
  if (error) throw new Error(`Speichern fehlgeschlagen: ${error.message}`);
  console.log(`[${name}] ${rows.length} Termine gespeichert`);
}
