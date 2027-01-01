// Liest die Webseiten der Häuser und zeigt das Ergebnis, ohne etwas zu
// speichern (kein Datenbankzugang nötig). Aufruf: npm run check-venue-sites
import { collect as feierwerk } from '../sources/feierwerk/index';
import { collect as muffatwerk } from '../sources/muffatwerk/index';
import { collect as pasingerFabrik } from '../sources/pasinger_fabrik/index';
import { collect as eventfabrik } from '../sources/eventfabrik/index';

let failed = false;
for (const [name, collect] of Object.entries({ feierwerk, muffatwerk, 'pasinger-fabrik': pasingerFabrik, eventfabrik })) {
  try {
    const events = await collect();
    for (const e of events) console.log(`ROW ${JSON.stringify(e)}`);
    console.log(`SUM ${name}: ${events.length} Termine, ohne Uhrzeit ${events.filter((e) => !e.start_time).length}, ohne Bild ${events.filter((e) => !e.image_url).length}`);
    if (events.length === 0) failed = true;
  } catch (err) {
    failed = true;
    console.log(`SUM ${name}: FEHLER ${err}`);
  }
}
process.exit(failed ? 1 : 0);
