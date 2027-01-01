import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';
import { berlinToday } from '../../core/timezone';
import { fetchText, pause, saveEvents, squish, type VenueEvent } from '../../core/venueSite';

// Eventfabrik München betreibt TonHalle und Technikum im Werksviertel —
// ersetzt seit 2027-01 die in-muenchen.de-Quellen technikum und tonhalle
// (403 seit 2026-12-16). Die Übersicht nennt Titel, Datum und Uhrzeit, die
// Halle steht nur auf der Detailseite (im <title>).
const LIST_URL = 'https://www.eventfabrik-muenchen.de/events/';
const MAX_PAGES = 12;
const ADDRESSES: Record<string, string> = {
  'TonHalle München': 'Atelierstr. 24, 81671 München',
  Technikum: 'Speicherstr. 26, 81671 München',
};

const CATEGORIES: Record<string, string> = { konzert: 'Konzerte', musical: 'Theater', theater: 'Theater', party: 'Clubs', comedy: 'Comedy & Kabarett' };

export function parseList(html: string, today: string): { events: VenueEvent[]; lastPage: number } {
  const $ = cheerio.load(html);
  const events: VenueEvent[] = [];
  $('.efm_event.the-loop__item').each((_, el) => {
    const card = $(el);
    const url = card.find('a.card__permalink').attr('href');
    const title = squish(card.find('.entry-title').first().text());
    const when = squish(card.find('.event-start').first().text()).match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*\|\s*(\d{1,2}):(\d{2}))?/);
    const id = card.attr('class')?.match(/\bpost-(\d+)\b/)?.[1];
    if (!url || !title || !when || !id) return;
    const startDate = `${when[3]}-${when[2].padStart(2, '0')}-${when[1].padStart(2, '0')}`;
    if (startDate < today) return;
    const kind = card.attr('class')?.match(/efm_event_category-([\w-]+)/)?.[1] ?? '';
    events.push({
      source_id: `eventfabrik-${id}`,
      title,
      description: null,
      category: CATEGORIES[kind] ?? 'Kultur',
      start_date: startDate,
      start_time: when[4] ? `${when[4].padStart(2, '0')}:${when[5]}` : null,
      end_date: null,
      location_name: '',
      address: null,
      organizer: null,
      source_url: url,
      image_url: null,
      price_info: null,
      sold_out: null,
    });
  });
  const lastPage = Math.max(1, ...$('[data-page-target]').map((_, a) => Number($(a).attr('data-page-target'))).get().filter(Number.isFinite));
  return { events, lastPage };
}

export type Detail = { location: string | null; image: string | null; cancelled: boolean; note: string };

// <title>: "Anaïs - 15. Januar 2027 - 20:00 - Technikum - Eventfabrik München"
// og:description beginnt mit denselben Angaben, danach der Fließtext — dort
// stehen auch Verlegungen ("wird vom WERK7 theater in die Alte Kongresshalle
// München verlegt").
export function parseDetail(html: string): Detail {
  const $ = cheerio.load(html);
  const pageTitle = squish($('title').first().text());
  const note = squish($('meta[property="og:description"]').attr('content') ?? '').replace(/^.*?\d{4} - \d{1,2}:\d{2} - [^-]+ - /, '');
  const regular = pageTitle.match(/\d{4} - \d{1,2}:\d{2} - (.+) - Eventfabrik München$/)?.[1] ?? null;
  const moved = note.match(/\b(?:in|ins)\s+(?:die|das|den)?\s*([A-ZÄÖÜ][^.,!]{2,50}?)\s+(?:verlegt|hochverlegt)/)?.[1] ?? null;
  return {
    location: moved ?? regular,
    image: $('meta[property="og:image"]').attr('content') ?? null,
    cancelled: /\b(abgesagt|entfällt)\b/i.test(note),
    note,
  };
}

export async function collect(): Promise<VenueEvent[]> {
  const today = berlinToday();
  const listed = new Map<string, VenueEvent>();
  for (let page = 1, last = 1; page <= Math.min(last, MAX_PAGES); page++) {
    const result = parseList(await fetchText(page === 1 ? LIST_URL : `${LIST_URL}page/${page}/`), today);
    for (const event of result.events) listed.set(event.source_id, event);
    last = Math.max(last, result.lastPage);
    await pause(1500);
  }

  const events: VenueEvent[] = [];
  for (const event of listed.values()) {
    try {
      const detail = parseDetail(await fetchText(event.source_url));
      if (/verlegt|verschoben|abgesagt|entfällt/i.test(detail.note)) console.log(`[eventfabrik] Hinweis bei "${event.title}" (${event.start_date}, ${detail.location}): ${detail.note.slice(0, 160)}`);
      if (!detail.cancelled && detail.location) {
        events.push({ ...event, location_name: detail.location, address: ADDRESSES[detail.location] ?? null, image_url: detail.image });
      }
    } catch (err) {
      console.warn('[eventfabrik] Detailseite nicht lesbar', event.source_url, err);
    }
    await pause(1500);
  }
  return events;
}

export async function run() {
  await saveEvents('eventfabrik', await collect());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

export default run;
