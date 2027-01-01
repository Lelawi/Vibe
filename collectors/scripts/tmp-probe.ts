import * as cheerio from 'cheerio';
import { fetchText } from '../core/venueSite';
const $ = cheerio.load(await fetchText('https://www.muffatwerk.de/de/events'));
$('.entry.event').slice(36, 39).each((_, e) => console.log('TILE', $.html(e).replace(/ data-astro-cid-\w+=""/g, '').slice(0, 1800)));
const j = JSON.parse(await fetchText('https://pasinger-fabrik.de/wp-json/tribe/events/v1/events?per_page=50&start_date=2027-01-12&end_date=2027-02-28'));
for (const e of j.events) console.log('CAT', e.title.slice(0, 50), '|', (e.categories ?? []).map((c: any) => c.slug).join(','), '|', e.start_date, e.end_date, '|', e.venue?.venue, '|', e.venue?.address);
console.log('CAT total year', JSON.parse(await fetchText('https://pasinger-fabrik.de/wp-json/tribe/events/v1/events?per_page=1&start_date=2027-01-01&end_date=2027-12-31')).total);
