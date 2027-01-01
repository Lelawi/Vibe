import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';
import { berlinToday } from '../../core/timezone';
import { fetchText, pause, saveEvents, squish, type VenueEvent } from '../../core/venueSite';

// Eigene Programmseite des Feierwerks. Bis 2026-12-16 kam das Programm über
// in-muenchen.de, das seitdem jeden Abruf mit 403 ablehnt. Die Übersicht
// enthält alle Termine im Server-HTML (geprüft 2027-01-01), aber ohne
// Uhrzeit — die steht nur auf der Detailseite.
const BASE_URL = 'https://www.feierwerk.de';
const PROGRAM_URL = `${BASE_URL}/konzert-kulturprogramm/kkp`;
const ADDRESS = 'Hansastraße 39-41, 81373 München';
const OWN_ROOMS = /^(hansa 39|kranhalle|orangehouse|sunny red|farbenladen|workshopraum|feierwerk)/i;

export function parseOverview(html: string, today: string): VenueEvent[] {
  const $ = cheerio.load(html);
  const events: VenueEvent[] = [];
  $('.event-fullwidth-card').each((_, el) => {
    const card = $(el);
    const href = card.find('a[href*="/konzert-kulturprogramm/detail/"]').first().attr('href');
    const match = href?.match(/\/detail\/((\d{2})-(\d{2})-(\d{4})_[^/?#]+)/);
    if (!href || !match) return;
    const startDate = `${match[4]}-${match[3]}-${match[2]}`;
    if (startDate < today) return;

    const artists = card.find('.event-artist-name').map((_, a) => {
      const name = $(a).clone();
      name.find('em').remove();
      return squish(name.text());
    }).get().filter(Boolean);
    const title = squish(card.find('.event-name').text()) || squish(card.find('.event-collection-name').text()) || artists.join(', ');
    if (!title) return;
    const banner = squish(card.find('.event-fullwidth-image').text());
    if (/abgesagt|entfällt/i.test(`${banner} ${title}`)) return;

    const room = squish(card.find('.location-1col-2col-3col').first().text()).replace(/^\|\s*/, '') || 'Feierwerk';
    const own = OWN_ROOMS.test(room);
    // Mehrere Säle ("Kranhalle | Hansa 39") -> nur das Haus; die Funkstation
    // ist ein Feierwerk-Ableger in Freimann mit eigener Adresse.
    const locationName = room.includes('|') || /^feierwerk/i.test(room) ? 'Feierwerk'
      : own ? `Feierwerk, ${room}`
      : /^(funkstation|südpolstation|dschungelpalast|trafixx)/i.test(room) ? `Feierwerk ${room.replace(/\s*\(.*\)$/, '')}`
      : room;
    const image = card.find('img.fullwidth-event-image').attr('src');
    events.push({
      source_id: `feierwerk-${match[1]}`,
      title,
      description: artists.length > 0 && artists.join(', ') !== title ? `Mit ${artists.join(', ')}` : null,
      category: artists.length > 0 ? 'Konzerte' : 'Kultur',
      start_date: startDate,
      start_time: null,
      end_date: null,
      location_name: locationName,
      address: own ? ADDRESS : null,
      organizer: 'Feierwerk',
      source_url: new URL(href, BASE_URL).toString(),
      image_url: image ? new URL(image, BASE_URL).toString() : null,
      price_info: null,
      sold_out: /ausverkauft|ausgebucht/i.test(banner) ? true : null,
    });
  });
  return events;
}

export function parseDetail(html: string): { startTime: string | null; priceInfo: string | null } {
  const info = squish(cheerio.load(html)('.additional-info').first().text());
  const time = (label: string) => info.match(new RegExp(`${label}:\\s*(\\d{1,2}):(\\d{2})`, 'i'));
  const start = time('BEGINN') ?? time('EINLASS');
  const price = info.match(/(?:VVK|AK):\s*(\d+(?:,\d{1,2})?)\s*EURO/i);
  return {
    startTime: start ? `${start[1].padStart(2, '0')}:${start[2]}` : null,
    priceInfo: /eintritt(?: ist)? frei|kostenlos/i.test(info) ? 'Kostenlos' : price ? `${price[1]} EUR` : null,
  };
}

export async function collect(): Promise<VenueEvent[]> {
  const events = parseOverview(await fetchText(PROGRAM_URL), berlinToday());
  for (const event of events) {
    await pause(1500);
    try {
      const detail = parseDetail(await fetchText(event.source_url));
      event.start_time = detail.startTime;
      event.price_info = detail.priceInfo;
      // Reihen ohne Band, die spät beginnen ("Black Opera", 22 Uhr), sind Clubnächte.
      if (event.category === 'Kultur' && detail.startTime && detail.startTime >= '21:00') event.category = 'Clubs';
    } catch (err) {
      console.warn('[feierwerk] Detailseite nicht lesbar', event.source_url, err);
    }
  }
  return events;
}

export async function run() {
  await saveEvents('feierwerk', await collect());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

export default run;
