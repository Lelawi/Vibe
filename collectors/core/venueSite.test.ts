import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOverview, parseDetail as parseFeierwerkDetail } from '../sources/feierwerk/index';
import { parseProgram } from '../sources/muffatwerk/index';
import { toEvents, type ApiEvent } from '../sources/pasinger_fabrik/index';
import { parseList, parseDetail } from '../sources/eventfabrik/index';

const TODAY = '2027-01-01';

test('feierwerk: Datum aus dem Link, Saal, Bands; Vergangenes fällt weg', () => {
  const card = (slug: string, room: string) => `<div class="event-fullwidth-card"><div class="event-fullwidth-image"><a href="/konzert-kulturprogramm/detail/${slug}"><img class="fullwidth-event-image" src="/a.jpg"></a></div>
    <div class="event-date-location">Fr. | <strong>08.01.</strong><span class="location-4col-5col"> | ${room}</span><span class="location-1col-2col-3col"> | ${room} </span></div>
    <div class="event-name"><h3>Abend</h3></div><h2 class="event-artist-name">Mechanic Tyrants <em class="small">| Speedmetal</em></h2></div>`;
  const events = parseOverview(card('08-01-2027_abend', 'Orangehouse') + card('31-12-2026_alt', 'Hansa 39') + card('09-01-2027_x', 'Kranhalle | Hansa 39'), TODAY);
  assert.deepEqual(events.map((e) => [e.start_date, e.location_name]), [['2027-01-08', 'Feierwerk, Orangehouse'], ['2027-01-09', 'Feierwerk']]);
  assert.equal(events[0].description, 'Mit Mechanic Tyrants');
  assert.deepEqual(parseFeierwerkDetail('<div class="additional-info"><strong>EINLASS:</strong> 19:00 UHR | <strong>BEGINN:</strong> 19:30 UHR | <strong>VVK:</strong> 24,77 EURO</div>'), { startTime: '19:30', priceInfo: '24,77 EUR' });
});

test('muffatwerk: verlegte und abgesagte Termine raus, mehrere Tage einzeln', () => {
  const tile = (slug: string, date: string, status: string, place: string) => `<div class="entry event"><a class="tile-link" href="/de/events/${slug}"><span>Name</span></a><div class="date">${date}</div>
    <div class="center"><span class="supertitle">${status}</span></div><div class="circle">Konzert</div><div class="hover-in"><a class="entry-data center">Name Ort: ${place} —Mo <time datetime="20:00">20:00</time></a></div></div>`;
  const events = parseProgram([
    tile('a-2027-01-15', '15.01<br>27', 'Verlegt auf 30.05.2027', 'Ampere'),
    tile('b-2027-01-16', '16.01<br>27', 'abgesagt', 'Ampere'),
    tile('c-2027-01-17', '17.01<br>27', 'ausverkauft', 'Technikum (verlegt aus dem Strom)'),
    tile('d-2027-01-12', '12.01.27<br>&amp;<br>13.01.27', '', 'Muffathalle'),
  ].join(''), TODAY);
  assert.deepEqual(events.map((e) => [e.source_id, e.start_date, e.location_name, e.sold_out]), [
    ['muffatwerk-c-2027-01-17', '2027-01-17', 'Technikum', true],
    ['muffatwerk-d-2027-01-12', '2027-01-12', 'Muffathalle', null],
    ['muffatwerk-d-2027-01-12-2027-01-13', '2027-01-13', 'Muffathalle', null],
  ]);
});

test('pasinger-fabrik: Ausstellung wird ein Zeitraum, Theater bleibt einzeln, Kurse raus', () => {
  const item = (id: number, title: string, day: string, slug: string, end = day): ApiEvent => ({ id, title, url: `https://x/${id}`, start_date: `${day} 15:00:00`, end_date: `${end} 17:00:00`, categories: [{ slug }], venue: { venue: 'Kleine Bühne' } });
  const events = toEvents([
    item(1, 'Fake Noise,  True Image', '2027-01-03', 'ausstellung'), item(2, 'Fake Noise, True Image', '2027-01-02', 'ausstellung'), item(3, 'Fake Noise, True Image', '2027-03-14', 'ausstellung'),
    item(4, 'Third Floor &#8211; Gruppe', '2027-01-07', 'theater'), item(5, 'Third Floor &#8211; Gruppe', '2027-01-08', 'theater'),
    item(6, 'Yoga', '2027-01-04', 'kurse-und-workshops', '2027-02-15'),
  ], TODAY);
  assert.deepEqual(events.map((e) => [e.title, e.start_date, e.end_date]), [
    ['Fake Noise, True Image', '2027-01-02', '2027-03-14'],
    ['Third Floor – Gruppe', '2027-01-07', null],
    ['Third Floor – Gruppe', '2027-01-08', null],
  ]);
});

test('eventfabrik: Übersicht ohne Doppelkarte, Halle und Verlegung von der Detailseite', () => {
  const { events, lastPage } = parseList(`<li class="the-loop__item post-12 efm_event efm_event_category-konzert"><div class="efm-card the-loop__item"><a class="card__permalink" href="https://x/e/"></a><span class="event-start">Do. 7.1.2027 | 20:00</span><h3 class="entry-title">Band</h3></div></li><a data-page-target="7">7</a>`, TODAY);
  assert.deepEqual(events.map((e) => [e.source_id, e.start_date, e.start_time, e.category]), [['eventfabrik-12', '2027-01-07', '20:00', 'Konzerte']]);
  assert.equal(lastPage, 7);
  const page = (note: string) => `<title>Conni - Das Musical - 23. Januar 2027 - 13:30 - WERK7 theater - Eventfabrik München</title><meta property="og:description" content="23. Januar 2027 - 13:30 - WERK7 theater - ${note}">`;
  assert.equal(parseDetail(page('Schön.')).location, 'WERK7 theater');
  assert.equal(parseDetail(page('Conni wird vom WERK7 theater in die Alte Kongresshalle München verlegt.')).location, 'Alte Kongresshalle München');
  assert.equal(parseDetail(page('Das Konzert wird abgesagt.')).cancelled, true);
});
