-- Einmaliges Aufräumen nach den Collector-Fixes vom 2027-01-01.
--
-- muenchen-stadtportal speicherte ersten und letzten Termin eines Programms
-- als durchgehenden Zeitraum ("Bodo Wartke" 15.10.2026–07.10.2027, tatsächlich
-- zwei einzelne Auftritte). Dedup übertrug dieses Enddatum zusätzlich auf
-- richtige Einzeltermine anderer Quellen. Folge: längst vergangene Auftritte
-- blieben monatelang sichtbar, mit totem Ticket-Link. Der Collector
-- unterscheidet das jetzt (resolveSchedule in
-- sources/muenchen_stadtportal/index.ts), hier wird der Bestand bereinigt.

do $$
begin
-- Keine Quellen-Prüfung, source_checked_at nicht anfassen (siehe 0049). Gilt
-- nur für diese Transaktion.
perform set_config('vibe.skip_source_check', 'on', true);

-- 1) Fremde Zeilen: Enddatum entfernen, das nicht von der Quelle selbst kam,
--    sondern nachträglich eingetragen wurde (event_changes: vorher leer).
--    Ausgenommen Enddaten, die von Resident Advisor stammen (Clubnächte bis
--    zum Folgetag, richtig).
update events e
set end_date = null
where e.end_date > e.start_date
  and e.end_date >= current_date
  and e.source_id not like 'muenchen-stadtportal-%'
  and e.source_id not like 'resident-advisor-%'
  and exists (
    select 1 from event_changes c
    where c.event_id = e.id
      and 'end_date' = any(c.changed_fields)
      and c.old_values->>'end_date' is null
      and c.new_values->>'end_date' = e.end_date::text
  )
  and not exists (
    select 1 from events r
    where r.source_id like 'resident-advisor-%'
      and r.duplicate_of = e.id
      and r.end_date = e.end_date
  );

-- 2) muenchen-stadtportal: nur Ausstellungen (27885), Märkte (28105, 28085)
--    und Einträge ohne Ticket-Link außerhalb von Theater/Comedy sind echte
--    Zeiträume — gleiche Regel wie im Collector.
update events
set end_date = null
where source_id like 'muenchen-stadtportal-%'
  and end_date is not null
  and end_date >= current_date
  and split_part(source_id, '-', 3) not in ('27885', '28105', '28085')
  and (
    split_part(source_id, '-', 3) in ('27905', '28092', '27883')
    or (source_url is not null and source_url not like 'https://www.muenchen.de/%')
  );

-- 3) Abgesagte Termine, die als normales Event angezeigt wurden.
delete from events
where source_id like 'muenchen-stadtportal-%'
  and start_date >= current_date - 1
  and title ~* '(entfällt|abgesagt)';

-- 4) Duplikat-Verweise auf inzwischen vergangene Einträge lösen: sonst blieben
--    kommende Termine unsichtbar, die am falschen Zeitraum hingen.
update events d
set duplicate_of = null
from events k
where d.duplicate_of = k.id
  and d.start_date >= current_date
  and k.start_date < current_date
  and (k.end_date is null or k.end_date < current_date);

end;
$$;
