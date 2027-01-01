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
  let $ = cheerio.load(await get('https://www.feierwerk.de/konzert-kulturprogramm/kkp'));
  $('[class*="banner"],[class*="sold"],[class*="cancel"],[class*="booked"]').slice(0, 8).each((_, e) => console.log('BANNER', clean($.html(e)).slice(0, 300)));
  const load = $('*').filter((_, e) => /Lade weitere/.test($(e).clone().children().remove().end().text())).first(); console.log('LOADMORE', clean($.html(load.parent())).slice(0, 1500));
  for (const d of ['08-01-2027_black-opera', '08-01-2027_calling-from-the-cosmic-crypt-5']) {
    $ = cheerio.load(await get('https://www.feierwerk.de/konzert-kulturprogramm/detail/' + d)); $('nav,#fwmenu,header,footer,form').remove();
    const h = clean($('#innercontent').html() ?? '').replace(/<!--.*?-->/g, ''); const at = h.search(/event-detail|Einlass|Beginn/); console.log('AT', at, h.length); console.log(h.slice(0, 7000));
  }
  $ = cheerio.load(await get('https://www.muffatwerk.de/de/events'));
  const ev = $('a[href*="/de/events/"]').filter((_, e) => /\d{4}-\d{2}-\d{2}$/.test($(e).attr('href') ?? ''));
  for (const k of [0, 30]) { const a = ev.eq(k); for (let up = 1; up <= 5; up++) { const p = a.parents().eq(up - 1); console.log('UP', k, up, p.prop('tagName'), p.attr('class'), p.find('a').length); } console.log(clean($.html(a.parents().eq(k ? 3 : 2))).slice(0, 4500)); }
  for (const w of ['abgesagt', 'verlegt', 'ausverkauft']) { const e = $('*').filter((_, x) => new RegExp(w, 'i').test($(x).clone().children().remove().end().text())).first(); console.log('STATUS', w, clean($.html(e.parent())).slice(0, 700)); }
  const j = JSON.parse(await get('https://pasinger-fabrik.de/wp-json/tribe/events/v1/events?per_page=50&start_date=2027-01-01&end_date=2027-03-31'));
  console.log('PF', j.total, j.total_pages, j.next_rest_url);
  for (const e of j.events.slice(0, 30)) console.log(JSON.stringify({ id: e.id, t: e.title, s: e.start_date, e: e.end_date, all: e.all_day, cost: e.cost, v: e.venue?.venue, c: e.categories?.map((c: any) => c.slug), tags: e.tags?.map((c: any) => c.slug), st: e.status, web: e.website, u: e.url }));
  const pg = await get('https://www.eventfabrik-muenchen.de/events/'); $ = cheerio.load(pg);
  console.log('PAG', clean($('[class*="pagination"],[class*="facetwp"],[class*="pager"]').map((_, e) => $.html(e)).get().join('\n')).slice(0, 2500));
  $('.the-loop__item').each((_, e) => console.log('CARD', $(e).attr('class')?.replace(/has-[\w-]+/g, '').trim(), '|', $(e).text().replace(/\s+/g, ' ').trim(), '|', $(e).find('a.card__permalink').attr('href')));
  for (const u of ['https://www.eventfabrik-muenchen.de/events/page/2/', 'https://www.eventfabrik-muenchen.de/event/page/2/', 'https://www.eventfabrik-muenchen.de/wp-json/wp/v2/types']) { const t = await get(u); if (u.includes('json')) console.log(t.slice(0, 200), [...t.matchAll(/"rest_base":"([^"]+)"/g)].map((m) => m[1])); else { const q = cheerio.load(t); q('.the-loop__item').slice(0, 30).each((_, e) => console.log('CARD', q(e).text().replace(/\s+/g, ' ').trim())); } }
  for (const s of ['anais', 'conni-das-musical-3']) { $ = cheerio.load(await get(`https://www.eventfabrik-muenchen.de/event/${s}/`)); console.log('TITLE', $('title').text(), '| og', $('meta[property="og:image"]').attr('content'), $('meta[property="og:description"]').attr('content')); $('header,footer,nav').remove(); console.log(clean($('main').html() ?? '').slice(0, 3500)); }
}
main().catch((e) => { console.error(e); process.exit(1); });
