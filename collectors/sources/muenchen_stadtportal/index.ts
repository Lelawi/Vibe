import fetch from 'node-fetch';
import * as cheerio from 'cheerio';
import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'url';
import { getCoordinates } from '../../core/geocode';
import { buildStableSourceId } from '../../core/scrape';
import { berlinToday } from '../../core/timezone';

// Das offizielle Stadtportal muenchen.de (NICHT zu verwechseln mit dem
// bereits genutzten privaten Magazin in-muenchen.de, siehe muenchen_de/
// p1/feierwerk etc.) betreibt unter /veranstaltungen/event/konzerte eine
// stadtweite, filterbare Veranstaltungsdatenbank mit echtem schema.org-
// Microdata im Server-HTML (itemprop="event"/"name"/"startDate"/...) — trotz
// des "konzerte" im URL-Pfad zeigt die Seite OHNE Kategorie-Filter faktisch
// alle Rubriken (verifiziert 2026-08: u.a. ein Kinder-Ausflugsprogramm ohne
// jeden Musikbezug erschien auf Seite 1). "konzerte" ist also nur der
// Einstiegspfad, nicht der Scope.
const BASE_URL = 'https://www.muenchen.de/veranstaltungen/event/konzerte';

// Bewusst nur Nicht-Musik-Rubriken (IDs aus dem "Kategorie"-Mehrfachauswahl-
// Feld der Seite, per Direktabruf ermittelt, 2026-08): Konzerte/Rock&Pop/
// HipHop/Electronic/Jazz/Klassik/Volksmusik werden hier ausgeklammert, weil
// eventim/backstage/muenchenticket diese bereits deutlich abdecken — das
// spart Requests und vermeidet unnötige Dubletten, statt eine kombinierte
// Mehrfachauswahl zu nutzen (die per Direktabruf mit `[]`-Query-Syntax 0
// Treffer lieferte, während dieselbe ID einzeln zuverlässig funktionierte —
// vermutlich ein serverseitiges Problem mit dem Mehrfachauswahl-Encoding,
// nicht mit den einzelnen IDs selbst).
const CATEGORIES: { id: string; category: string }[] = [
  { id: '27905', category: 'Theater' },
  { id: '28092', category: 'Comedy & Kabarett' },
  { id: '27883', category: 'Comedy & Kabarett' },
  { id: '27885', category: 'Ausstellungen' },
  { id: '27895', category: 'Familie & Kinder' },
  { id: '28105', category: 'Märkte' },
  { id: '28085', category: 'Märkte' },
  { id: '27888', category: 'Feiern' },
];

// 30 Tage statt eines größeren Horizonts wie bei eventim (180 Tage): die
// Seite deckt ALLE Münchner Rubriken gemeinsam ab (nicht nur Konzerte), ein
// einzelner 30-Tage-Testabruf ohne Kategorie-Filter lieferte bereits 40
// Seiten á 30 Events (~1200 Events). Pro Rubrik hier einzeln deutlich
// weniger, aber über 8 Rubriken hinweg summiert sich das — 30 Tage hält die
// Gesamt-Requestzahl im collect-all-Lauf in einem vertretbaren Rahmen.
// (Kategorien, bei denen ein Zeitraum wirklich "durchgehend geöffnet" heißt,
// stehen in RUNNING_CATEGORIES weiter unten.)
const HORIZON_DAYS = 30;
const MAX_PAGES_PER_CATEGORY = 15;
const MIN_REQUEST_SPACING_MS = 2000;
const MAX_REQUEST_SPACING_MS = 4000;

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
  Referer: 'https://www.muenchen.de/veranstaltungen',
};

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requestSpacingMs(): number {
  return Math.floor(
    MIN_REQUEST_SPACING_MS + Math.random() * (MAX_REQUEST_SPACING_MS - MIN_REQUEST_SPACING_MS + 1)
  );
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

// Fund 2027-01-01 (Nutzer-Meldung "Bodo Wartke steht ein ganzes Jahr drin"):
// startDate/endDate auf muenchen.de sind der erste und letzte Termin eines
// Programms, KEIN Zeitraum. Zwei Auftritte am 15.10.2026 und 07.10.2027
// wurden so zu einem Event, das ein Jahr lang "läuft" — und dessen Link nach
// dem ersten Auftritt auf "Nicht mehr verfügbar" bei München Ticket führte.
// Ein echter Zeitraum ist es nur bei Ausstellungen und Märkten, sonst
// höchstens bei Einträgen ohne Ticket-Link (z.B. "Molassic Park" unter
// Familie & Kinder). Theater und Comedy sind immer Einzeltermine; jeder
// Termin im Abruffenster hat auf der Seite eine eigene Karte.
const RUNNING_CATEGORIES = new Set(['27885', '28105', '28085']);
const PERFORMANCE_CATEGORIES = new Set(['27905', '28092', '27883']);

const CANCELLED_TITLE = /entfällt|abgesagt/i;

export interface RawItem {
  title: string;
  startDate: string | null;
  occurrenceDate: string | null;
  endDate: string | null;
  startTime: string | null;
  locationName: string | null;
  ticketUrl: string | null;
  detailUrl: string | null;
}

// Markup per Direktabruf verifiziert (2026-08):
// <li class="m-listing__list-item">
//   <div class="m-event-list-item" itemprop="event" itemscope itemtype="https://schema.org/Event">
//     <time itemprop="startDate" datetime="2026-08-07T12:00:00Z">...
//     <time itemprop="endDate" datetime="2026-08-28T12:00:00Z">...
//     <h3 class="m-event-list-item__headline" itemprop="name"><span>Titel</span></h3>
//     <p class="m-event-list-item__detail"><time datetime="07.08.2026 - 08:30:00">...</time> - <time datetime="...17:00:00">...</time></p>
//     <p class="m-event-list-item__detail" itemprop="location">Ort</p>
//     <a class="m-button ..." href="https://...">Tickets</a>
// Die eigene "Kategorie"-Spalte im Markup ist auf jeder Seite leer (per
// Direktabruf verifiziert) — deshalb wird die Kategorie hier NICHT aus dem
// HTML gelesen, sondern kommt aus dem CATEGORIES-Eintrag, mit dem die
// jeweilige Seite angefragt wurde.
//
// Bugfund 2026-08-13 (per Nutzer-Meldung "Inside the Suit" führte auf die
// generische Kategorie-Übersichtsseite, dann nach dem ersten Fix auf gar
// keinen Link/Google-Maps-Fallback): der Titel-Link
// h3.m-event-list-item__headline > a[itemprop="url"] verweist auf die
// ECHTE muenchen.de-Detailseite dieses konkreten Events (per Direktabruf
// verifiziert, z.B. /veranstaltungen/ausstellung-museen/familie-kinder/
// inside-suit-der-mensch-im-raumanzug) — wurde bisher komplett ignoriert,
// obwohl er auf jeder Karte vorhanden ist. Das ist ein zuverlässigerer
// Link als der optionale externe Ticket-Link (existiert für praktisch
// jedes Event, nicht nur für die mit Ticketverkauf) und war die
// eigentlich fehlende Zutat, nicht bloß "kein Fallback auf die
// Kategorieseite".
function parseListingPage($: cheerio.CheerioAPI): RawItem[] {
  const items: RawItem[] = [];

  $('.m-listing__list-item').each((_, el) => {
    const el$ = $(el);
    const titleLink = el$.find('.m-event-list-item__headline a[itemprop="url"]').first();
    const title = (titleLink.text() || el$.find('.m-event-list-item__headline').first().text()).replace(/\s+/g, ' ').trim();
    const startDate = el$.find('time[itemprop="startDate"]').first().attr('datetime')?.slice(0, 10) ?? null;
    const endDate = el$.find('time[itemprop="endDate"]').first().attr('datetime')?.slice(0, 10) ?? null;

    // Der tatsächliche (nächste) Termin steckt in einem zweiten, separaten
    // <time>-Paar im Format "DD.MM.YYYY - HH:MM:SS" (kein ISO) — das grobe
    // itemprop=startDate hat nur Tagesgranularität (immer 12:00:00Z) und ist
    // bei laufenden Ausstellungen ein täglich weiterwanderndes Datum
    // (Fund 2026-09-30). Datum UND Uhrzeit deshalb beide von hier.
    const timeAttr = el$.find('.m-event-list-item__detail time').first().attr('datetime') ?? '';
    const occurrenceMatch = timeAttr.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    const occurrenceDate = occurrenceMatch
      ? `${occurrenceMatch[3]}-${occurrenceMatch[2].padStart(2, '0')}-${occurrenceMatch[1].padStart(2, '0')}`
      : null;
    const timeMatch = timeAttr.match(/(\d{1,2}):(\d{2}):\d{2}\s*$/);
    const startTime = timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : null;

    const locationName = el$.find('.m-event-list-item__detail[itemprop="location"]').first().text().replace(/\s+/g, ' ').trim() || null;
    const ticketUrl = el$.find('.m-event-list-item__meta a[href]').first().attr('href') ?? null;
    const detailHref = titleLink.attr('href');
    const detailUrl = detailHref ? new URL(detailHref, 'https://www.muenchen.de').toString() : null;

    if (title && startDate) items.push({ title, startDate, occurrenceDate, endDate, startTime, locationName, ticketUrl, detailUrl });
  });

  return items;
}

// Die muenchen.de-Listing-Karten selbst haben KEIN <img> im Markup (per
// Direktabruf verifiziert, 2026-08) — anders als die anderen Felder gibt es
// hier nichts zum Scrapen. Zwei Fundgruben stattdessen, beide mit echtem
// og:image im Server-HTML: (1) muenchenticket.de, wenn der Ticket-Link
// dorthin zeigt (per Nutzer-Beispiel verifiziert: "Putsch - Anleitung zur
// Zerstörung einer Demokratie"), (2) seit dem detailUrl-Fund vom 2026-08-13
// (siehe parseListingPage-Kommentar) auch muenchen.de selbst — die eigene
// Detailseite hat ebenfalls ein echtes og:image (per Direktabruf verifiziert:
// "Inside the Suit" liefert .../inside_the_suit_raumanzug3.jpg). Andere
// Ticket-Hosts (eventim, reservix, ...) bleiben bewusst ohne eigene
// og:image-Heuristik.
export interface Schedule {
  startDate: string;
  endDate: string | null;
  // Datumsteil der source_id: Enddatum bei Zeiträumen (das Startdatum wandert
  // täglich), sonst der Termin selbst.
  idDate: string;
}

export function resolveSchedule(
  item: Pick<RawItem, 'title' | 'startDate' | 'occurrenceDate' | 'endDate' | 'ticketUrl'>,
  categoryId: string,
  today: string
): Schedule | null {
  if (!item.startDate || CANCELLED_TITLE.test(item.title)) return null;
  const spansDays = Boolean(item.endDate && item.endDate > item.startDate);
  const isRunning =
    spansDays &&
    (RUNNING_CATEGORIES.has(categoryId) || (!PERFORMANCE_CATEGORIES.has(categoryId) && !item.ticketUrl));

  if (isRunning) {
    // Laufende Ausstellungen behalten, solange ihr Ende nicht vorbei ist —
    // vorher fielen sie raus, sobald ihr itemprop-Startdatum in der
    // Vergangenheit lag ("Yalla").
    if (item.endDate! < today) return null;
    const startDate = item.occurrenceDate && item.occurrenceDate >= today ? item.occurrenceDate : item.startDate;
    return { startDate, endDate: item.endDate !== startDate ? item.endDate : null, idDate: item.endDate! };
  }

  const date = item.occurrenceDate ?? item.startDate;
  return date < today ? null : { startDate: date, endDate: null, idDate: date };
}

// Eine laufende Ausstellung hat pro Öffnungstag eine Karte, alle mit derselben
// source_id. Maßgeblich ist die früheste: vorher gewann die letzte, dadurch
// standen laufende Ausstellungen immer ~3 Wochen in der Zukunft und fehlten
// unter "Heute" ("Barcelona Moderna", Fund 2027-01-01).
export function keepEarliest<T extends { source_id: string; start_date: string }>(rows: T[]): T[] {
  const earliest = new Map<string, T>();
  for (const row of rows) {
    const current = earliest.get(row.source_id);
    if (!current || row.start_date < current.start_date) earliest.set(row.source_id, row);
  }
  return Array.from(earliest.values());
}

const ogImageCache = new Map<string, string | null>();

async function fetchOgImage(url: string): Promise<string | null> {
  if (ogImageCache.has(url)) return ogImageCache.get(url)!;
  let image: string | null = null;
  try {
    const res = await fetch(url, { headers: BROWSER_HEADERS });
    if (res.ok) {
      const html = await res.text();
      const match = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
      image = match?.[1] ?? null;
    }
  } catch {
    // Bild bleibt null, kein harter Fehler für den restlichen Collector-Lauf.
  }
  ogImageCache.set(url, image);
  return image;
}

// Preisangaben stehen auf muenchen.de nicht in einem eigenen strukturierten
// Feld, sondern (wenn überhaupt) als Nebensatz im freien Beschreibungstext
// (itemprop="description") — per Nutzer-Meldung 2026-08-13 ("unbekleidet |
// ausgezogen" hat dort klar "Der Eintritt ist frei.") und per Stichprobe
// über 33 weitere Ausstellungs-/Fest-Detailseiten verifiziert: 5 davon
// nannten denselben "Eintritt ist frei"-Satz, aber KEINE einzige nannte
// einen konkreten bezahlten Preis im Fließtext — bezahlte Preise stehen
// offenbar nur auf dem externen Ticket-Anbieter, nie hier. Deshalb bewusst
// nur eine Freitext-Erkennung für "kostenlos", kein allgemeiner Preis-
// Extraktor: ein Nicht-Treffer heißt nicht "kostenpflichtig", sondern nur
// "nicht erwähnt" (price_info bleibt dann wie bisher null, siehe
// Spaltenkommentar in 0002_add_price_and_availability.sql).
const FREE_ADMISSION_PATTERN =
  /eintritt\s+(ist\s+)?frei|freier\s+eintritt|eintritt\s+kostenlos|kostenloser\s+eintritt|eintritt\s+kostenfrei|kostenfreier\s+eintritt/i;

interface DetailPageInfo {
  image: string | null;
  priceInfo: string | null;
}

const detailPageCache = new Map<string, DetailPageInfo>();

// Wie fetchOgImage, aber liest zusätzlich den Beschreibungstext auf freien
// Eintritt aus — nur für muenchen.de-eigene Detailseiten sinnvoll (siehe
// FREE_ADMISSION_PATTERN-Kommentar), deshalb ein separater Cache statt
// fetchOgImage einfach zu erweitern (die Ticket-Host-Fälle unten brauchen
// weiterhin nur das Bild, kein zweites Muster auf fremden Seiten suchen).
async function fetchDetailPageInfo(url: string): Promise<DetailPageInfo> {
  if (detailPageCache.has(url)) return detailPageCache.get(url)!;
  let info: DetailPageInfo = { image: null, priceInfo: null };
  try {
    const res = await fetch(url, { headers: BROWSER_HEADERS });
    if (res.ok) {
      const html = await res.text();
      const imageMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
      const descMatch = html.match(/itemprop="description">([\s\S]*?)<\/p>/);
      const descText = descMatch ? descMatch[1].replace(/<[^>]+>/g, ' ') : '';
      info = {
        image: imageMatch?.[1] ?? null,
        priceInfo: FREE_ADMISSION_PATTERN.test(descText) ? 'Kostenlos' : null,
      };
    }
  } catch {
    // Bleibt bei { image: null, priceInfo: null }, kein harter Fehler für den restlichen Collector-Lauf.
  }
  detailPageCache.set(url, info);
  return info;
}

async function fetchCategoryPage(categoryId: string, from: string, to: string, page: number): Promise<cheerio.CheerioAPI | null> {
  const query = new URLSearchParams({
    search: '1',
    type: 'intro',
    page: String(page),
    'field_subevent_start_date_value_1[date]': from,
    'field_subevent_end_date_value[date]': to,
    'field_category_one_target_id[]': categoryId,
  });
  const url = `${BASE_URL}?${query}`;

  const res = await fetch(url, { headers: BROWSER_HEADERS });
  if (!res.ok) {
    console.warn(`[muenchen-stadtportal] category ${categoryId} page ${page} failed`, res.status);
    return null;
  }
  const html = await res.text();
  return cheerio.load(html);
}

export async function run() {
  console.log('[muenchen-stadtportal] starting');
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) { console.log('[muenchen-stadtportal] missing supabase envs — skipping'); return; }
  const supabase = createClient(supabaseUrl, supabaseKey);

  const today = new Date();
  const from = isoDate(today);
  const to = isoDate(addDays(today, HORIZON_DAYS - 1));
  const todayBerlin = berlinToday();
  const collected: any[] = [];

  // Bild/Preis bereits bekannter Events wiederverwenden statt bei jedem Lauf
  // jede Detail- bzw. Ticketseite neu zu laden (inkl. 2–4s Pause pro Abruf
  // war das ~39 von 80 Minuten des Gesamtlaufs, für eine Handvoll neuer
  // Treffer). Nur Events ohne Bild werden noch nachgeschlagen.
  const known = new Map<string, { image_url: string | null; price_info: string | null; start_date: string }>();
  for (let offset = 0; ; offset += 1000) {
    const { data: page, error: knownError } = await supabase
      .from('events')
      .select('source_id,image_url,price_info,start_date')
      .like('source_id', 'muenchen-stadtportal-%')
      .or(`start_date.gte.${todayBerlin},end_date.gte.${todayBerlin}`)
      .order('source_id', { ascending: true })
      .range(offset, offset + 999);
    if (knownError) { console.warn('[muenchen-stadtportal] loading known events failed', knownError); break; }
    for (const row of page ?? []) known.set(row.source_id as string, { image_url: row.image_url as string | null, price_info: row.price_info as string | null, start_date: row.start_date as string });
    if (!page || page.length < 1000) break;
  }

  for (const { id: categoryId, category } of CATEGORIES) {
    try {
      let page = 0;
      let sawAnyItem = false;
      while (page < MAX_PAGES_PER_CATEGORY) {
        const $ = await fetchCategoryPage(categoryId, from, to, page);
        await wait(requestSpacingMs());
        if (!$) break;

        const items = parseListingPage($);
        if (items.length === 0) break;
        sawAnyItem = true;

        for (const item of items) {
          const schedule = resolveSchedule(item, categoryId, todayBerlin);
          if (!schedule) continue;
          // Bewusst NICHT ticketUrl als Identität: dieselbe Aufführung wird
          // auf muenchen.de teils mit mehreren verschiedenen Ticket-Links
          // gezeigt (z.B. je Preiskategorie, oder mit einem pro Abruf
          // wechselnden Tracking-Parameter in der URL) — mit ticketUrl als
          // Hash-Grundlage erzeugte das bei jedem Collector-Lauf eine NEUE
          // source_id für dieselbe reale Veranstaltung, statt sie zu
          // aktualisieren (per Nutzer-Screenshot, 2026-08-09: "Dionysos" kam
          // an nur 3 Tagen auf 25 einzelne Zeilen). Titel+Ort ist die
          // stabile, tatsächliche Identität einer Aufführung.
          const idSource = `${item.title}::${item.locationName ?? ''}`;
          // Identität eines Mehrtages-Events = Titel+Ort+Enddatum, NICHT das
          // (täglich weiterwandernde) Startdatum — vorher entstand für jede
          // laufende Ausstellung jeden Tag eine neue Zeile ("Inside the
          // Suit" 108 Zeilen, 86 davon gleichzeitig sichtbar).
          const sourceId = buildStableSourceId(`muenchen-stadtportal-${categoryId}`, idSource, schedule.idDate);
          const coords = await getCoordinates(supabase, item.locationName ?? 'München', null, 'München');
          const existing = known.get(sourceId);
          const cached = existing?.image_url ? existing : undefined;
          // Startdatum laufender Ausstellungen nicht täglich weiterschieben.
          const startDate = schedule.endDate && existing && existing.start_date <= todayBerlin && existing.start_date < schedule.startDate
            ? existing.start_date
            : schedule.startDate;
          let imageUrl: string | null = cached?.image_url ?? null;
          let priceInfo: string | null = cached?.price_info ?? null;
          const ticketHost = item.ticketUrl ? (() => { try { return new URL(item.ticketUrl!).hostname; } catch { return null; } })() : null;
          if (cached) {
            // schon bekannt, kein erneuter Detailabruf
          } else if (item.ticketUrl && ticketHost?.endsWith('muenchenticket.de')) {
            imageUrl = await fetchOgImage(item.ticketUrl);
            await wait(requestSpacingMs());
          } else if (item.detailUrl) {
            const info = await fetchDetailPageInfo(item.detailUrl);
            imageUrl = info.image;
            priceInfo = info.priceInfo;
            await wait(requestSpacingMs());
          }
          collected.push({
            source_id: sourceId,
            title: item.title,
            description: null,
            category,
            subcategory: null,
            start_date: startDate,
            start_time: item.startTime,
            end_date: schedule.endDate,
            location_name: item.locationName,
            address: null,
            city: 'München',
            organizer: null,
            // Kein Fallback auf BASE_URL (die generische Kategorie-Listing-
            // Seite, per Nutzer-Meldung 2026-08-09: "Jetzt geht's rund –
            // Kreisläufe statt Abfälle" landete dadurch auf einer unrelated
            // Konzert-Übersichtsseite). Stattdessen: externer Ticket-Link,
            // wenn vorhanden, sonst die echte muenchen.de-Detailseite
            // dieses konkreten Events (per Nutzer-Meldung 2026-08-13:
            // "Inside the Suit" hatte nach dem ersten Fix GAR keinen Link
            // mehr, obwohl muenchen.de sehr wohl eine eigene Detailseite
            // dafür hat — die wurde bisher nur nie erfasst, siehe
            // parseListingPage-Kommentar oben). Nur wenn wirklich beides
            // fehlt, bleibt source_url leer.
            source_url: item.ticketUrl ?? item.detailUrl ?? null,
            image_url: imageUrl,
            price_info: priceInfo,
            sold_out: null,
            latitude: coords?.latitude ?? null,
            longitude: coords?.longitude ?? null,
          });
        }

        page += 1;
      }
      console.log(`[muenchen-stadtportal] category ${category} (${categoryId}): ${page} Seiten, sawAnyItem=${sawAnyItem}`);
    } catch (err) {
      console.warn(`[muenchen-stadtportal] error for category ${category} (${categoryId})`, err);
    }
  }

  if (collected.length === 0) { console.log('[muenchen-stadtportal] no events parsed'); return; }
  console.log('[muenchen-stadtportal] upserting', collected.length, 'events');
  const { error } = await supabase.from('events').upsert(keepEarliest(collected), { onConflict: 'source_id' });
  if (error) console.error('[muenchen-stadtportal] upsert error', error);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}

export default run;
