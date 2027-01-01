import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'url';
import { berlinToday } from '../../core/timezone';
import { fetchPageTitle } from '../../core/urlProbe';

const ALGOLIA_APP_ID = 'UB6RVTVAFZ';
const ALGOLIA_API_KEY = '46f011a35c180f5a07a2210276ca04b7';
const ALGOLIA_URL = `https://${ALGOLIA_APP_ID.toLowerCase()}-dsn.algolia.net/1/indexes/*/queries`;

interface AlgoliaHit {
  objectID: string;
  event_object_id: string;
  event: { id: string; title: string; hero_media?: string[] };
  external_shop_link: string;
  uri: string;
  venue: { title: string; city: string };
  organizer?: { title: string };
  category?: { lvl0?: string; lvl1?: string };
  date: number;
  date_display_mode?: string;
  type?: string;
  visible: boolean;
  _geoloc?: { lat: number; lng: number };
  hero_media?: string[];
}

// hero_media kommt als "file://<id>" (interne Algolia-Referenz), das reale
// Bild liegt bei Cloudflare Images unter einer festen Account-URL — per
// direktem Seitenabruf verifiziert (og:image auf einer echten Event-Seite:
// https://www.muenchenticket.de/cdn-cgi/imagedelivery/<hash>/<id>/public).
const MUENCHENTICKET_IMAGE_BASE = 'https://www.muenchenticket.de/cdn-cgi/imagedelivery/G-nI_gKZu0ITxcZoDAx8pA';

function heroMediaToImageUrl(heroMedia?: string[]): string | null {
  const ref = heroMedia?.[0];
  if (!ref) return null;
  const id = ref.replace(/^file:\/\//, '');
  return id ? `${MUENCHENTICKET_IMAGE_BASE}/${id}/public` : null;
}

function unixToDateTime(unixSeconds: number) {
  const date = new Date(unixSeconds * 1000);
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const timeStr = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return { date: dateStr, time: timeStr };
}

// Algolia liefert pro Suche höchstens 1000 Treffer (paginationLimitedTo),
// es gibt aber ~2.450 kommende Aufführungen in München. Vorher wurde nur
// Seite 0 (300 Treffer) gelesen. Jetzt: Zeitraum in 30-Tage-Fenster teilen
// (per numericFilters auf date) und jedes Fenster vollständig abrufen.
const WINDOW_DAYS = 30;
const HORIZON_DAYS = 365;
const MAX_HITS_PER_QUERY = 1000;

async function queryAlgolia(fromUnix: number, toUnix: number, page: number): Promise<{ hits: AlgoliaHit[]; nbHits: number; nbPages: number }> {
  const params = new URLSearchParams({
    query: '',
    hitsPerPage: String(MAX_HITS_PER_QUERY),
    page: String(page),
    // Der Index gruppiert per distinct Aufführungen desselben Stücks — das
    // würde genau die Termine wieder zusammenfassen, die hier einzeln
    // gebraucht werden, und begrenzt hitsPerPage auf ~500 (bei 1000 kam
    // "400 Invalid distinct value", Lauf 2026-09-30).
    distinct: 'false',
    facetFilters: JSON.stringify([['venue.city:München']]),
    numericFilters: JSON.stringify([`date>=${fromUnix}`, `date<${toUnix}`]),
  }).toString();

  const response = await fetch(ALGOLIA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Algolia-Api-Key': ALGOLIA_API_KEY,
      'X-Algolia-Application-Id': ALGOLIA_APP_ID,
    },
    body: JSON.stringify({
      requests: [{ indexName: 'prod_PERFORMANCES', params }],
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(`München Ticket API antwortete mit Status ${response.status}`);
  }

  const data = await response.json();
  return { hits: data.results[0].hits, nbHits: data.results[0].nbHits, nbPages: data.results[0].nbPages };
}

export async function fetchMuenchenTicketEvents(): Promise<AlgoliaHit[]> {
  const all: AlgoliaHit[] = [];
  const start = Math.floor(Date.now() / 1000) - 86_400; // gestern, Filter auf "heute" folgt in run()
  for (let offset = 0; offset < HORIZON_DAYS; offset += WINDOW_DAYS) {
    const from = start + offset * 86_400;
    const to = start + (offset + WINDOW_DAYS) * 86_400;
    // Normalerweise eine Seite (~700 Aufführungen pro 30 Tage); weitere
    // Seiten nur zur Sicherheit. Algolia liefert pro Suche insgesamt max.
    // 1000 Treffer — darüber hilft nur ein kleineres Fenster.
    const first = await queryAlgolia(from, to, 0);
    all.push(...first.hits);
    for (let page = 1; page < first.nbPages; page++) {
      all.push(...(await queryAlgolia(from, to, page)).hits);
    }
    if (first.nbHits > MAX_HITS_PER_QUERY) {
      console.warn(`[muenchenticket] Fenster ab Tag ${offset}: ${first.nbHits} Treffer, nur ${MAX_HITS_PER_QUERY} abrufbar — WINDOW_DAYS verkleinern`);
    }
  }
  return all;
}

export function normalizeEvent(hit: AlgoliaHit) {
  const { date, time } = unixToDateTime(hit.date);
  const rawSubcategory = hit.category?.lvl1;
  const subcategory = rawSubcategory?.includes('>')
    ? rawSubcategory.split('>')[1].trim()
    : rawSubcategory ?? null;

  return {
    // Pro Aufführung (objectID), nicht pro Stück: vorher fielen alle Termine
    // eines Stücks auf eine source_id zusammen und der zuletzt gelesene
    // gewann ("PHILOPHOBIA" stand nur auf dem 20.10., obwohl es auch am
    // 30.09. und 01.10. lief).
    source_id: `muenchenticket-${hit.event_object_id}-${hit.objectID}`,
    title: hit.event.title,
    description: null,
    category: hit.category?.lvl0 ?? 'Sonstiges',
    subcategory,
    start_date: date,
    start_time: time,
    // Immer Einzeltermine. Ausdrücklich null, damit ein von Dedup
    // übernommenes falsches Enddatum beim nächsten Lauf verschwindet.
    end_date: null,
    location_name: hit.venue.title,
    address: null,
    city: hit.venue.city,
    organizer: hit.organizer?.title ?? hit.venue.title,
    source_url: hit.external_shop_link || `https://www.muenchenticket.de/${hit.uri}`,
    image_url: heroMediaToImageUrl(hit.event?.hero_media ?? hit.hero_media),
    latitude: hit._geoloc?.lat ?? null,
    longitude: hit._geoloc?.lng ?? null,
  };
}

// Termine, die München Ticket nicht mehr in der Suche führt, blieben bisher
// ewig stehen; ihr Link endet auf "Nicht mehr verfügbar" (Nutzer-Meldung
// 2027-01-01). Aus der Suche zu fehlen reicht als Löschgrund aber NICHT:
// ausverkaufte Konzerte fehlen dort ebenfalls, ihre Seite ist jedoch intakt
// (geprüft am Fürstenrieder Schlosskonzert 07.03.2027). Deshalb wird die
// Seite selbst gefragt.
const STALE_AFTER_DAYS = 2;
// Erster Lauf (2027-01-01, 170 Seiten im Sekundentakt): 108 Seiten ohne
// verwertbare Antwort, vermutlich Drosselung. Deshalb weniger und langsamer,
// in zufälliger Reihenfolge (geprüfte intakte Termine bleiben in der Liste,
// sonst kämen immer dieselben dran), und Abbruch, sobald nichts mehr
// Brauchbares zurückkommt. Über einige Tage kommt so jeder Termin dran.
const MAX_LINK_CHECKS = 60;
const LINK_CHECK_SPACING_MS = 4000;
const MAX_UNCLEAR_IN_A_ROW = 5;

export function isGonePage(status: number | undefined, title: string | null): boolean {
  if (status === 404 || status === 410) return true;
  return /nicht mehr verf(ü|u\u0308|&uuml;|&#252;|&#xfc;)gbar/i.test(title ?? '');
}

type LinkState = 'ok' | 'gone' | 'unclear';

async function checkLink(url: string): Promise<LinkState> {
  const { probe, title } = await fetchPageTitle(url, 200_000);
  if (isGonePage(probe.status, title)) return 'gone';
  if (probe.outcome === 'reachable' && title) return 'ok';
  console.warn(`[muenchenticket] Seite unklar (${title === null && probe.outcome === 'reachable' ? 'kein Titel' : probe.reason}): ${url}`);
  return 'unclear';
}

export async function removeDeadLinks(
  supabase: SupabaseClient,
  controlUrls: string[],
  check: (url: string) => Promise<LinkState> = checkLink,
  spacingMs = LINK_CHECK_SPACING_MS
): Promise<number> {
  // Gegenprobe mit Terminen, die gerade im Verkauf sind: ist keiner davon
  // erreichbar, hat die Seite eine Störung oder blockt uns — nichts löschen.
  let siteWorks = false;
  for (const url of controlUrls) {
    if ((await check(url)) === 'ok') { siteWorks = true; break; }
  }
  if (!siteWorks) {
    console.warn('[muenchenticket] Gegenprobe fehlgeschlagen, tote Links werden heute nicht entfernt');
    return 0;
  }
  const staleBefore = new Date(Date.now() - STALE_AFTER_DAYS * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('events')
    .select('id,title,source_url')
    .or('source_id.like.muenchenticket-%,source_id.like.muenchen-stadtportal-%')
    .like('source_url', '%muenchenticket.de/event/%')
    .gte('start_date', berlinToday())
    .lt('source_checked_at', staleBefore)
    .limit(1000);
  if (error) { console.warn('[muenchenticket] Veraltete Termine konnten nicht geladen werden', error); return 0; }

  const candidates = (data ?? [])
    .map((row) => ({ row, rank: Math.random() }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_LINK_CHECKS)
    .map(({ row }) => row);
  const gone: string[] = [];
  let checked = 0;
  let unclear = 0;
  let unclearInARow = 0;
  for (const row of candidates) {
    await new Promise((resolve) => setTimeout(resolve, spacingMs));
    const state = await check(row.source_url as string);
    checked++;
    if (state === 'gone') gone.push(row.id as string);
    if (state !== 'unclear') { unclearInARow = 0; continue; }
    unclear++;
    if (++unclearInARow >= MAX_UNCLEAR_IN_A_ROW) break;
  }
  console.log(`[muenchenticket] ${checked} von ${data?.length ?? 0} nicht mehr gelisteten Terminen geprüft: ${gone.length} Links tot, ${unclear} unklar`);
  // In Blöcken, damit die ID-Liste in die Request-URL passt.
  for (let i = 0; i < gone.length; i += 50) {
    const { error: deleteError } = await supabase.from('events').delete().in('id', gone.slice(i, i + 50));
    if (deleteError) console.warn('[muenchenticket] Tote Termine konnten nicht entfernt werden', deleteError);
  }
  return gone.length;
}

export async function run() {
  console.log('München-Ticket-Collector gestartet...');
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) { console.log('[muenchenticket] missing supabase envs — skipping'); return; }

  const hits = await fetchMuenchenTicketEvents();
  console.log(`${hits.length} Treffer von München Ticket erhalten`);

  const today = berlinToday();
  const realEvents = hits.filter(
    (h) =>
      h.visible &&
      h.type !== 'MUSEUM' &&
      h.date_display_mode !== 'hide_all' &&
      unixToDateTime(h.date).date >= today
  );
  console.log(`${realEvents.length} davon mit echtem, zukünftigem Termin`);

  const normalizedEvents = realEvents.map(normalizeEvent);

  const deduplicatedMap = new Map(normalizedEvents.map((e) => [e.source_id, e]));
  const deduplicatedEvents = Array.from(deduplicatedMap.values());
  console.log(`${deduplicatedEvents.length} nach Entfernen von Duplikaten`);

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { error } = await supabase
    .from('events')
    .upsert(deduplicatedEvents, { onConflict: 'source_id' });

  if (error) {
    console.error('Fehler beim Speichern:', error);
    return;
  }

  console.log(`${deduplicatedEvents.length} Events gespeichert/aktualisiert.`);

  // Altbestand im früheren Format "muenchenticket-<event_object_id>" (ein
  // Termin pro Stück, siehe normalizeEvent) entfernen — erst nach einem
  // erfolgreichen Upsert mit plausibler Menge, damit ein leerer oder
  // gescheiterter Abruf nicht den Bestand löscht.
  if (deduplicatedEvents.length >= 100) {
    const { error: legacyError, count } = await supabase
      .from('events')
      .delete({ count: 'exact' })
      .filter('source_id', 'match', '^muenchenticket-[A-Za-z0-9]+$');
    if (legacyError) console.warn('[muenchenticket] Altbestand konnte nicht entfernt werden', legacyError);
    else if (count) console.log(`[muenchenticket] ${count} Zeilen im alten ID-Format entfernt`);

    const controlUrls = deduplicatedEvents
      .map((e) => e.source_url)
      .filter((url) => url.includes('muenchenticket.de/event/'))
      .slice(-3);
    await removeDeadLinks(supabase, controlUrls);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

export default run;