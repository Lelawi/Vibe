const U='https://ub6rvtvafz-dsn.algolia.net/1/indexes/*/queries';
async function q(p){const r=await fetch(U,{method:'POST',headers:{'X-Algolia-Api-Key':'46f011a35c180f5a07a2210276ca04b7','X-Algolia-Application-Id':'UB6RVTVAFZ'},body:JSON.stringify({requests:[{indexName:'prod_PERFORMANCES',params:new URLSearchParams(p).toString()}]})});const j=await r.json();return j.results?.[0]??j}
const now=Math.floor(Date.now()/1000);
const a=await q({query:'',hitsPerPage:'1000',distinct:'false',facetFilters:JSON.stringify([['venue.city:München']]),numericFilters:JSON.stringify([`date>=${now-86400}`,`date<${now+30*86400}`])});
const hits=a.hits??[];console.log('hits',hits.length,a.nbHits);
const show=h=>console.log(JSON.stringify(h,(k,v)=>k==='_highlightResult'||k==='_snippetResult'?undefined:typeof v==='string'&&v.length>200?v.slice(0,200)+'…':v));
for(const id of ['445881','445867','445918','445882','445919']){const h=hits.find(h=>String(h.objectID)===id);console.log('==',id,h?'':'FEHLT');if(h)show(h)}
const d={};const walk=(o,p)=>{for(const[k,v]of Object.entries(o)){if(k.startsWith('_'))continue;const key=p+k;if(v&&typeof v==='object'&&!Array.isArray(v))walk(v,key+'.');else{const s=JSON.stringify(v);(d[key]??=new Map()).set(s,(d[key].get(s)??0)+1)}}};hits.forEach(h=>walk(h,''));
console.log('== Felder');for(const[k,m]of Object.entries(d)){console.log(k,m.size,m.size<=15?[...m].map(([v,n])=>v.slice(0,50)+':'+n).join(' | '):'z.B. '+[...m.keys()][0].slice(0,80))}
for(const id of ['445881','445882']){const r=await fetch(`https://www.muenchenticket.de/event/circus-festival-der-artisten-37450/${id}/`,{headers:{'User-Agent':'VibeApp-EventAggregator/1.0 (nicht-kommerzieller München Event-Aggregator)'}});const t=await r.text();console.log('== Seite',id,r.status,t.length);
for(const m of t.matchAll(/verfügbar|ausverkauft|sold.?out|availab|Restkarten|salesStat|sales_|keine Tickets|InStock|SoldOut|Tickets kaufen|ticketshop|api[./][a-z]/gi))console.log('  ',t.slice(Math.max(0,m.index-120),m.index+160).replace(/\s+/g,' '));
console.log('  Scripts',[...t.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]).join(' '));
for(const m of t.matchAll(/application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g))console.log('  LD',m[1].slice(0,1500));
await new Promise(r=>setTimeout(r,4000))}
