import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import { berlinToday } from '../../core/timezone';
import { fetchText, htmlToText, pause, saveEvents, type VenueEvent } from '../../core/venueSite';

// Öffentliche Kalender-Schnittstelle der Pasinger Fabrik (WordPress-Plugin
// "The Events Calendar") — ersetzt seit 2027-01 die in-muenchen.de-Seite
// (403 seit 2026-12-16).
const API_URL = 'https://pasinger-fabrik.de/wp-json/tribe/events/v1/events';
const ADDRESS = 'August-Exter-Str. 1, 81245 München';
// Ein Jahr (~600 Einträge, 13 Abrufe): ein kürzeres Fenster würde das Ende
// langer Ausstellungen abschneiden und täglich verschieben.
const HORIZON_DAYS = 365;
const MAX_PAGES = 20;

export interface ApiEvent {
  id: number;
  title: string;
  url: string;
  start_date: string; // "2027-01-02 15:00:00", Berliner Wandzeit
  end_date: string;
  all_day?: boolean;
  cost?: string;
  image?: { url?: string } | false;
  venue?: { venue?: string; address?: string; zip?: string; city?: string } | [];
  categories?: { slug: string }[];
}

function categoryFor(slugs: string[]): string {
  const has = (pattern: RegExp) => slugs.some((s) => pattern.test(s));
  if (has(/^ausstellung/)) return 'Ausstellungen';
  if (has(/kinder|familie/)) return 'Familie & Kinder';
  if (has(/kabarett|comedy/)) return 'Comedy & Kabarett';
  if (has(/theater|oper|musical|tanz/)) return 'Theater';
  if (has(/musik|konzert|jazz|klassik/)) return 'Konzerte';
  if (has(/kurs|workshop/)) return 'Workshops';
  return 'Kultur';
}

export function toEvents(items: ApiEvent[], today: string): VenueEvent[] {
  const events = new Map<string, VenueEvent>();
  for (const item of items) {
    const slugs = (item.categories ?? []).map((c) => c.slug);
    const title = htmlToText(item.title);
    const startDate = item.start_date.slice(0, 10);
    if (!title || startDate < today || /abgesagt|entfällt/i.test(title)) continue;
    const isExhibition = slugs.some((s) => s.startsWith('ausstellung'));
    // Mehrwöchige Kurse (Yoga, Rückbildung) bucht man als Ganzes — kein
    // Veranstaltungstermin.
    if (!isExhibition && (slugs.includes('familienbildung') || item.end_date.slice(0, 10) > addDays(startDate, 1))) continue;

    const venue = Array.isArray(item.venue) ? undefined : item.venue;
    const room = venue?.venue ? htmlToText(venue.venue) : null;
    // Eigenständige Bühne im Haus, steht bei allen Quellen unter ihrem Namen.
    const isVielLaerm = /viel lärm um nichts/i.test(room ?? '');
    const elsewhere = Boolean(venue?.address && !/august-exter/i.test(venue.address));
    const cost = item.cost ? htmlToText(item.cost) : '';
    const event: VenueEvent = {
      // Ausstellungen haben einen Eintrag pro Öffnungstag -> eine Zeile mit
      // Zeitraum, deren ID kein (wanderndes) Datum enthält.
      source_id: isExhibition
        ? `pasinger-fabrik-ausstellung-${createHash('md5').update(title.toLowerCase()).digest('hex').slice(0, 16)}`
        : `pasinger-fabrik-${item.id}`,
      title,
      description: null,
      category: isVielLaerm ? 'Theater' : categoryFor(slugs),
      start_date: startDate,
      start_time: item.all_day ? null : item.start_date.slice(11, 16),
      end_date: null,
      location_name: room && (elsewhere || isVielLaerm) ? room : room && !/^pasinger fabrik/i.test(room) ? `Pasinger Fabrik, ${room}` : 'Pasinger Fabrik',
      address: elsewhere ? [venue!.address, [venue!.zip, venue!.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : ADDRESS,
      organizer: 'Pasinger Fabrik',
      source_url: item.url,
      image_url: (item.image && item.image.url) || null,
      price_info: /^(kostenlos|frei|0)/i.test(cost) ? 'Kostenlos' : cost || null,
      sold_out: null,
    };
    const existing = events.get(event.source_id);
    if (!existing) { events.set(event.source_id, event); continue; }
    const first = event.start_date < existing.start_date ? event : existing;
    const last = [event.start_date, existing.start_date, existing.end_date ?? ''].sort().at(-1)!;
    events.set(event.source_id, { ...first, end_date: last > first.start_date ? last : null });
  }
  return [...events.values()];
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export async function collect(): Promise<VenueEvent[]> {
  const today = berlinToday();
  const items: ApiEvent[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const query = new URLSearchParams({ per_page: '50', page: String(page), start_date: today, end_date: addDays(today, HORIZON_DAYS) });
    const data = JSON.parse(await fetchText(`${API_URL}?${query}`)) as { events: ApiEvent[]; total_pages: number };
    items.push(...data.events);
    if (page >= data.total_pages) break;
    await pause(1500);
  }
  return toEvents(items, today);
}

export async function run() {
  await saveEvents('pasinger-fabrik', await collect());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

export default run;
