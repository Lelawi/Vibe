const U='https://ub6rvtvafz-dsn.algolia.net/1/indexes/*/queries';
async function q(p){const r=await fetch(U,{method:'POST',headers:{'X-Algolia-Api-Key':'46f011a35c180f5a07a2210276ca04b7','X-Algolia-Application-Id':'UB6RVTVAFZ'},body:JSON.stringify({requests:[{indexName:'prod_PERFORMANCES',params:new URLSearchParams(p).toString()}]})});return (await r.json()).results[0]}
const now=Math.floor(Date.now()/1000);const hits=[];
for(let o=0;o<365;o+=30){const a=await q({query:'',hitsPerPage:'1000',distinct:'false',facetFilters:JSON.stringify([['venue.city:München']]),numericFilters:JSON.stringify([`date>=${now+o*86400}`,`date<${now+(o+30)*86400}`])});hits.push(...a.hits)}
console.log('hits',hits.length);
const c={};for(const h of hits){const p=h.presale?.start>now?'vor VVK':h.presale?.end&&h.presale.end<now?'VVK vorbei':'VVK läuft';const k=[`avail=${h.is_available}`,`online=${h.online_available}`,h.free>0?'free>0':'free='+h.free,p,h.type,h.external_shop_link?'extern':'-'].join(' ');(c[k]??=[]).push(h)}
for(const[k,v]of Object.entries(c).sort((a,b)=>b[1].length-a[1].length))console.log(v.length,k,'| z.B.',[...new Set(v.map(h=>h.event.title.slice(0,30)+' @'+h.venue.title.slice(0,20)))].slice(0,5).join(' ; '));
const circ=hits.filter(h=>h.event_object_id.startsWith('37450'));console.log('circus',circ.map(h=>new Date(h.date*1000).toISOString().slice(0,10)+':'+h.is_available+':'+h.free).join(' '));
const un=hits.filter(h=>!h.is_available);const byV={};for(const h of un)(byV[h.venue.location]??=0,byV[h.venue.location]++);console.log('NEIN je Haus',JSON.stringify(Object.entries(byV).sort((a,b)=>b[1]-a[1]).slice(0,20)));
console.log('IDS',un.map(h=>h.objectID).join(','));
const z=hits.filter(h=>h.is_available===false&&h.free===0&&h.presale?.start<=now);
console.log('ZERO',z.map(h=>h.objectID).join(','));
console.log('ZLIST',[...new Set(z.map(h=>h.event.title.slice(0,45)+' @'+h.venue.location))].join(' ; '));
console.log('BLOCK',hits.filter(h=>h.is_available===false&&h.free>0&&h.presale?.start<=now&&h.presale?.end>now).map(h=>h.objectID+':'+h.free).join(','));
