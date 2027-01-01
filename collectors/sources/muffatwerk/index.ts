import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';
import { berlinToday } from '../../core/timezone';
import { fetchText, saveEvents, squish, type VenueEvent } from '../../core/venueSite';

// Eigene Programmseite des Muffatwerks (Muffathalle, Ampere, Café, Studios) —
// ersetzt seit 2027-01 die beiden in-muenchen.de-Quellen muffathalle und
// muffatwerk (403 seit 2026-12-16). Eine einzige Seite enthält das gesamte
// Programm im Server-HTML (geprüft 2027-01-01).
const BASE_URL = 'https://www.muffatwerk.de';
const PROGRAM_URL = `${BASE_URL}/de/events`;
const ADDRESS = 'Zellstraße 4, 81667 München';

function categoryFor(kind: string): string {
  if (/konzert|musik|festival/i.test(kind)) return 'Konzerte';
  if (/party|club/i.test(kind)) return 'Clubs';
  if (/tanz|theater|performance/i.test(kind)) return 'Theater';
  return 'Kultur';
}

export function parseProgram(html: string, today: string): VenueEvent[] {
  const $ = cheerio.load(html);
  const events: VenueEvent[] = [];
  $('.entry.event').each((_, el) => {
    const tile = $(el);
    const href = tile.find('a.tile-link').attr('href');
    const match = href?.match(/\/events\/(.+-(\d{4}-\d{2}-\d{2}))$/);
    const title = squish(tile.find('a.tile-link').text());
    if (!href || !match || !title) return;

    // "Verlegt auf 30.05.2027" = alter Termin, der neue steht als eigene
    // Kachel im Programm. "Verlegt in die Tonhalle" findet dagegen statt.
    const status = squish(tile.find('.supertitle').map((_, s) => $(s).text()).get().join(' '));
    if (/abgesagt|entfällt|(verlegt|verschoben) auf/i.test(status)) return;

    // Das Datum im Link ist das verlässliche (mit Jahr). Nennt die Kachel
    // mehrere Tage ("12.01.27 & 13.01.27"), sind das einzelne Vorstellungen.
    const listed = [...tile.find('.date').text().matchAll(/(\d{2})\.(\d{2})\.(\d{2})(?!\d)/g)].map((d) => `20${d[3]}-${d[2]}-${d[1]}`);
    const dates = listed.length > 1 ? [...new Set(listed)] : [match[2]];

    const details = tile.find('.hover-in a.entry-data.center').first();
    // "Technikum (verlegt aus dem Strom)" -> Technikum
    const rawPlace = (squish(details.text()).match(/Ort:\s*(.+?)\s*—/)?.[1] ?? 'Muffatwerk').replace(/\s*\(.*?\)/g, '').trim();
    const place = /^(hansa 39|kranhalle|orangehouse)$/i.test(rawPlace) ? `Feierwerk, ${rawPlace}` : rawPlace;
    const own = /muffat|ampere|studio/i.test(place);
    const image = tile.find('img.entry-picture').attr('src');
    for (const date of dates) {
      if (date < today) continue;
      events.push({
        source_id: `muffatwerk-${match[1]}${date === match[2] ? '' : `-${date}`}`,
        title,
        description: null,
        category: categoryFor(squish(tile.find('.circle').text())),
        start_date: date,
        start_time: tile.find('time').first().attr('datetime')?.match(/^\d{2}:\d{2}$/)?.[0] ?? null,
        end_date: null,
        location_name: place,
        address: own ? ADDRESS : null,
        organizer: 'Muffatwerk',
        source_url: new URL(href, BASE_URL).toString(),
        image_url: image ? new URL(image, BASE_URL).toString() : null,
        price_info: null,
        sold_out: /ausverkauft/i.test(status) ? true : null,
      });
    }
  });
  return events;
}

export async function collect(): Promise<VenueEvent[]> {
  return parseProgram(await fetchText(PROGRAM_URL), berlinToday());
}

export async function run() {
  await saveEvents('muffatwerk', await collect());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

export default run;
