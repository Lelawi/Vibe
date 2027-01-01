import * as cheerio from 'cheerio';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
async function get(u: string) { const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9' }, signal: AbortSignal.timeout(30000) }); const t = await r.text(); console.log(`\n##### ${r.status} ${t.length} ${u}`); await new Promise((x) => setTimeout(x, 2500)); return t; }
const clean = (h: string) => h.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, '').replace(/\s(srcset|sizes|style|data-src|data-srcset|loading|decoding)="[^"]*"/g, '').replace(/\s+/g, ' ');
function ld($: cheerio.CheerioAPI) { $('script[type="application/ld+json"]').each((_, e) => { const s = $(e).html() ?? ''; console.log('LD', s.length, s.replace(/\s+/g, ' ').slice(0, 1500)); }); }
function around($: cheerio.CheerioAPI, sel: string, up: number, n = 2, max = 3500) {
  const a = $(sel); console.log('COUNT', sel, a.length);
  const seen = new Set<any>(); let c = 0;
  a.each((_, e) => { if (c >= n) return; let p = $(e); for (let i = 0; i < up; i++) p = p.parent(); if (seen.has(p[0])) return; seen.add(p[0]); c++; console.log(`--- <${(p[0] as any)?.tagName} class="${p.attr('class')}">`, clean($.html(p)).slice(0, max)); });
}
async function main() {
  for (const h of ['www.feierwerk.de', 'www.muffatwerk.de', 'www.eventfabrik-muenchen.de']) console.log((await get(`https://${h}/robots.txt`)).slice(0, h.includes('feier') ? 200 : 3000));
  let $ = cheerio.load(await get('https://www.feierwerk.de/konzert-kulturprogramm/kkp')); ld($); around($, 'a[href*="/konzert-kulturprogramm/detail/"]', 2);
  const links = [...new Set($('a[href*="/konzert-kulturprogramm/detail/"]').map((_, e) => $(e).attr('href')!).get())]; console.log('LINKS', links.length, links.slice(0, 3), links.slice(-3));
  const u = new URL(links[1], 'https://www.feierwerk.de').toString(); $ = cheerio.load(await get(u)); ld($); console.log(clean($('main').html() ?? $('body').html() ?? '').slice(0, 6000));
  $ = cheerio.load(await get('https://www.muffatwerk.de/de/events')); ld($); around($, 'a[href*="/de/events/"]', 1); around($, 'a[href*="/de/events/"]', 3, 1, 5000);
  const ml = [...new Set($('a[href*="/de/events/"]').map((_, e) => $(e).attr('href')!).get())]; console.log('LINKS', ml.length, ml.slice(0, 5), ml.slice(-5));
  $ = cheerio.load(await get('https://pasinger-fabrik.de/veranstaltungen/kategorie/programm/')); ld($); around($, 'article', 0); 
  console.log('NEXT', $('a[rel="next"]').map((_, e) => $(e).attr('href')).get());
  console.log((await get('https://pasinger-fabrik.de/wp-json/tribe/events/v1/events?per_page=2')).slice(0, 3000));
  $ = cheerio.load(await get('https://www.eventfabrik-muenchen.de/events/')); ld($); around($, 'a[href*="/event/"]', 1); around($, 'a[href*="/event/"]', 3, 1, 5000);
  console.log('PAGES', [...new Set($('a[href*="page"],a[href*="seite"],a[href*="paged"]').map((_, e) => $(e).attr('href')).get())]);
  $ = cheerio.load(await get('https://www.eventfabrik-muenchen.de/event/anais/')); ld($); console.log(clean($('main').html() ?? $('body').html() ?? '').slice(0, 6000));
}
main().catch((e) => { console.error(e); process.exit(1); });
