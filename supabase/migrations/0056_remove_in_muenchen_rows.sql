-- Erst ausführen, NACHDEM feierwerk, muffatwerk, pasinger-fabrik und
-- eventfabrik einmal von den eigenen Webseiten der Häuser geschrieben haben.
--
-- Die alten Zeilen derselben Häuser stammen von in-muenchen.de (letzter Abruf
-- 2026-12-16), werden nie mehr aktualisiert und tragen oft eine falsche
-- Uhrzeit (z.B. "Lunatica Noctis" 03:00 statt 21:00) — deshalb erkennt Dedup
-- sie nicht als Duplikat. Alte IDs: <quelle>-<16 Hex>-<Datum>. Gelöscht wird
-- nur bis zum letzten Termin, den die neue Quelle kennt (Feierwerk
-- veröffentlicht nur etwa einen Monat im Voraus).
with replaced(old_prefix, new_pattern) as (
  values ('feierwerk',       '^feierwerk-\d{2}-\d{2}-\d{4}_'),
         ('muffatwerk',      '^muffatwerk-.+-\d{4}-\d{2}-\d{2}$'),
         ('muffathalle',     '^muffatwerk-.+-\d{4}-\d{2}-\d{2}$'),
         ('pasinger-fabrik', '^pasinger-fabrik-\d+$'),
         ('technikum',       '^eventfabrik-\d+$'),
         ('tonhalle',        '^eventfabrik-\d+$')
),
covered as (
  select r.old_prefix, max(e.start_date) as until
  from replaced r
  join events e on e.source_id ~ r.new_pattern
               and e.source_id !~ '-[0-9a-f]{16}-\d{4}-\d{2}-\d{2}$'
               and e.source_checked_at > now() - interval '2 days'
  group by 1
)
delete from events e
using covered c
where e.source_id ~ ('^' || c.old_prefix || '-[0-9a-f]{16}-\d{4}-\d{2}-\d{2}$')
  and e.start_date between current_date and c.until;
