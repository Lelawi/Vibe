import { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
} from 'react-native';
// expo-image statt react-native Image für das Event-Herobild (externe
// Quelle) — Disk-Caching zwischen Sessions, sonst gleiches Verhalten.
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { addEventToCalendar } from '../../lib/calendar';
import { shareEvent } from '../../lib/share';
import { useFavorites } from '../../lib/favorites';
import { useFollowedOrganizers } from '../../lib/followedOrganizers';
import { useFollowedArtists } from '../../lib/followedArtists';
import { useExclusions } from '../../lib/exclusions';
import { isPushSupported } from '../../lib/pushNotifications';
import { registerStrings, useTranslation } from '../../lib/strings';
import { categoryLabel } from '../../lib/eventCategories';
import { openExternalUrl } from '../../lib/openExternalUrl';
import type { Language } from '../../lib/language';
import { ticketVariantKind, ticketVariantLabel, parsePriceEur, sourceLabelFromUrl, formatPriceDisplay } from '../../lib/ticketVariants';

registerStrings({
  'event.back': { de: '‹ Übersicht', en: '‹ Overview' },
  'event.notFound': { de: 'Event nicht gefunden.', en: 'Event not found.' },
  'event.ticketPage': { de: 'Zur Ticketseite', en: 'Go to ticket page' },
  'event.openInGoogleMaps': { de: 'In Google Maps öffnen', en: 'Open in Google Maps' },
  'event.favorited': { de: 'Favorit', en: 'Favorited' },
  'event.favorite': { de: 'Merken', en: 'Save' },
  'event.when': { de: 'Wann', en: 'When' },
  'event.until': { de: 'bis', en: 'until' },
  'event.price': { de: 'Preis', en: 'Price' },
  'event.noPriceInfo': { de: 'Keine Preisinfo verfügbar', en: 'No price info available' },
  'event.ticketOptions': { de: 'Ticketoptionen', en: 'Ticket options' },
  'event.bestPrice': { de: 'Bestpreis', en: 'Best price' },
  'event.soldOut': { de: 'Ausverkauft', en: 'Sold out' },
  'event.where': { de: 'Wo', en: 'Where' },
  'event.genre': { de: 'Genre', en: 'Genre' },
  'event.artists': { de: 'Künstler', en: 'Artists' },
  'event.organizer': { de: 'Veranstalter', en: 'Organizer' },
  'event.hideTitle': { de: 'Nicht interessiert?', en: 'Not interested?' },
  'event.hideCategory': { de: 'Kategorie ausblenden', en: 'Hide category' },
  'event.hideOrganizer': { de: 'Veranstalter ausblenden', en: 'Hide organizer' },
  'event.hidden': { de: 'ausgeblendet – rückgängig', en: 'hidden – undo' },
  'event.hideHint': { de: 'Gilt für Liste und Karte. Verwalten unter Einstellungen › Ausblenden.', en: 'Applies to list and map. Manage in Settings › Hide.' },
  'event.following': { de: 'Gefolgt', en: 'Following' },
  'event.follow': { de: 'Folgen', en: 'Follow' },
  'event.moreFrom': { de: 'Weitere Events von', en: 'More events from' },
  'event.description': { de: 'Beschreibung', en: 'Description' },
  'event.dataQuality': { de: 'Datenqualität', en: 'Data quality' },
  'event.source': { de: 'Quelle', en: 'Source' },
  'event.lastChecked': { de: 'Zuletzt geprüft', en: 'Last checked' },
  'event.confirmedSources': { de: 'Bestätigende Quellen', en: 'Confirming sources' },
  'event.lastChange': { de: 'Letzte relevante Änderung', en: 'Last relevant change' },
  'event.noRecordedChange': { de: 'Keine Änderung protokolliert', en: 'No change recorded' },
  'event.linkCopied': { de: 'Link kopiert', en: 'Link copied' },
  'event.share': { de: 'Teilen', en: 'Share' },
  'event.saveToCalendar': { de: 'In Kalender speichern', en: 'Save to calendar' },
  'event.reportError': { de: 'Fehler melden', en: 'Report an issue' },
  'event.reportModalTitle': { de: 'Was stimmt nicht?', en: "What's wrong?" },
  'event.reportSent': { de: '✓ Danke, wird geprüft!', en: "✓ Thanks, we'll take a look!" },
  'event.reportNotePlaceholder': { de: 'Details (optional)', en: 'Details (optional)' },
  'event.cancel': { de: 'Abbrechen', en: 'Cancel' },
  'event.report': { de: 'Melden', en: 'Report' },
  'event.reportReason.address': { de: 'Ort/Adresse falsch', en: 'Location/address wrong' },
  'event.reportReason.datetime': { de: 'Datum/Uhrzeit falsch', en: 'Date/time wrong' },
  'event.reportReason.past': { de: 'Bereits vorbei', en: 'Already happened' },
  'event.reportReason.duplicate': { de: 'Doppelt vorhanden', en: 'Duplicate entry' },
  'event.reportReason.other': { de: 'Sonstiges', en: 'Other' },
});

// value bleibt Deutsch (an die DB gesendeter Wert, siehe submitReport) —
// nur labelKey wird je nach Sprache übersetzt angezeigt, damit sich am
// gespeicherten Datenformat/an der bestehenden manuellen Review-Auswertung
// nichts ändert.
const REPORT_REASONS: { value: string; labelKey: string }[] = [
  { value: 'Ort/Adresse falsch', labelKey: 'event.reportReason.address' },
  { value: 'Datum/Uhrzeit falsch', labelKey: 'event.reportReason.datetime' },
  { value: 'Bereits vorbei', labelKey: 'event.reportReason.past' },
  { value: 'Doppelt vorhanden', labelKey: 'event.reportReason.duplicate' },
  { value: 'Sonstiges', labelKey: 'event.reportReason.other' },
];

type EventDetail = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  subcategory: string | null;
  start_date: string;
  start_time: string | null;
  end_date: string | null;
  location_name: string | null;
  address: string | null;
  organizer: string | null;
  source_url: string | null;
  image_url: string | null;
  price_info: string | null;
  sold_out: boolean | null;
  latitude: number | null;
  longitude: number | null;
  source_id?: string | null;
  source_checked_at?: string | null;
  last_changed_at?: string | null;
};

type ArtistLink = { id: string; name: string };
type EventChange = { changed_fields: string[]; created_at: string };
type TicketOption = {
  id: string;
  title: string;
  source_url: string;
  price_info: string | null;
  start_time: string | null;
  sold_out: boolean | null;
};

function sourceLabel(sourceId: string | null | undefined): string {
  if (!sourceId) return 'Unbekannt';
  const prefix = sourceId.split('-').slice(0, 2).join('-');
  const labels: Record<string, string> = {
    'theatron': 'Theatron', 'eventim': 'Eventim', 'muenchenticket': 'München Ticket',
    'muenchen-de': 'muenchen.de', 'eintrittfrei-muenchen': 'Eintritt frei München',
  };
  return labels[prefix] ?? labels[sourceId.split('-')[0]] ?? sourceId.split('-')[0];
}

function formatCheckedAt(value: string, language: Language): string {
  return new Date(value).toLocaleString(language === 'de' ? 'de-DE' : 'en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function changeFieldLabel(field: string, language: Language): string {
  const de: Record<string, string> = {
    start_date: 'Datum', start_time: 'Uhrzeit', end_date: 'Enddatum',
    location_name: 'Ort', address: 'Adresse', price_info: 'Preis',
    sold_out: 'Verfügbarkeit', source_url: 'Quelllink',
  };
  const en: Record<string, string> = {
    start_date: 'date', start_time: 'time', end_date: 'end date',
    location_name: 'venue', address: 'address', price_info: 'price',
    sold_out: 'availability', source_url: 'source link',
  };
  return (language === 'de' ? de : en)[field] ?? field;
}

function formatDate(dateStr: string, timeStr: string | null, lang: Language) {
  const date = new Date(`${dateStr}T${timeStr ?? '00:00'}`);
  const dateFormatted = date.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  if (!timeStr) return dateFormatted;
  return lang === 'de' ? `${dateFormatted} · ${timeStr.slice(0, 5)} Uhr` : `${dateFormatted} · ${timeStr.slice(0, 5)}`;
}

function formatEndDate(dateStr: string, lang: Language) {
  return new Date(`${dateStr}T00:00`).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export default function EventDetailScreen() {
  const { t, language } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  // Unterer Sicherheitsabstand (Home-Indikator im iPhone-PWA), sonst lag die
  // Ticket-Leiste teils im Gestenbereich.
  const insets = useSafeAreaInsets();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied'>('idle');
  const [imageFailed, setImageFailed] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [reportNote, setReportNote] = useState('');
  const [reportStatus, setReportStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [artists, setArtists] = useState<ArtistLink[]>([]);
  const [changes, setChanges] = useState<EventChange[]>([]);
  const [confirmingSourceCount, setConfirmingSourceCount] = useState(1);
  const [ticketOptions, setTicketOptions] = useState<TicketOption[]>([]);
  const { isFavorite, toggleFavorite } = useFavorites();
  const { isFollowing, toggleFollow } = useFollowedOrganizers();
  const { exclusions, toggleCategory, toggleOrganizer } = useExclusions();
  const { isFollowingArtist, toggleArtist } = useFollowedArtists();

  useEffect(() => {
    async function loadEvent() {
      const baseFields = 'id, title, description, category, subcategory, start_date, start_time, end_date, location_name, address, organizer, source_url, image_url, price_info, sold_out, latitude, longitude, source_id';
      const enhancedResult = await supabase
        .from('events')
        .select(`${baseFields}, source_checked_at, last_changed_at`)
        .eq('id', id)
        .single();
      let data: any = enhancedResult.data;
      let error = enhancedResult.error;

      // Die App bleibt während des Rollouts kompatibel, falls Migration 0030
      // noch nicht auf der produktiven Datenbank ausgeführt wurde.
      if (error && /source_checked_at|last_changed_at/i.test(error.message)) {
        const fallback = await supabase.from('events').select(baseFields).eq('id', id).single();
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        console.error('Fehler beim Laden des Events:', error);
      } else {
        setEvent(data as EventDetail);
        const [{ data: relationRows }, { data: changeRows }, duplicateResult] = await Promise.all([
          supabase.from('event_artists').select('artist_id').eq('event_id', id),
          supabase.from('event_changes').select('changed_fields,created_at').eq('event_id', id).order('created_at', { ascending: false }).limit(3),
          // Volle Felder statt nur title/source_url: dieselbe Abfrage liefert
          // jetzt sowohl die "bestätigende Quellen"-Zählung unten als auch
          // die Ticketoptionen-Liste (Preisvergleich) — vorher fragte
          // Letzteres separat per location_name+Datum+ticketBaseTitle ab, was
          // z.B. "Carmen" (deutsches-theater) und "Carmen - Tanztheater von
          // Enrique Gasa Valga" (eventim) NIE zusammengeführt hätte
          // (ticketBaseTitle kennt nur Premium-/Flex-Suffixe, keine
          // allgemeinen Untertitel). Die duplicate_of-Beziehung übernimmt die
          // eigentliche "ist dasselbe Event"-Erkennung bereits zuverlässig
          // (siehe supabase/migrations/0035_word_similarity_dedup.sql).
          supabase.from('events').select('id,title,source_url,price_info,sold_out,start_time').eq('duplicate_of', id),
        ]);
        const artistIds = (relationRows ?? []).map((row) => row.artist_id as string);
        if (artistIds.length > 0) {
          const { data: artistRows } = await supabase.from('artists').select('id,display_name').in('id', artistIds);
          setArtists((artistRows ?? []).map((artist) => ({ id: artist.id as string, name: artist.display_name as string })));
        }
        setChanges((changeRows ?? []) as EventChange[]);
        const duplicateRows = duplicateResult.data ?? [];
        // Premium-/Flextickets sind Kaufoptionen derselben Quelle, keine
        // unabhängige Bestätigung der Eventdaten.
        setConfirmingSourceCount(
          1 + duplicateRows.filter((row) => ticketVariantKind(row.title, row.source_url) === null).length
        );

        const seenUrls = new Set<string>();
        const options: TicketOption[] = [];
        for (const row of [
          { id: data.id, title: data.title, source_url: data.source_url, price_info: data.price_info, start_time: data.start_time, sold_out: data.sold_out },
          ...duplicateRows,
        ]) {
          if (!row.source_url || seenUrls.has(row.source_url)) continue;
          seenUrls.add(row.source_url);
          options.push({
            id: row.id as string,
            title: row.title as string,
            source_url: row.source_url as string,
            price_info: row.price_info as string | null,
            start_time: row.start_time as string | null,
            sold_out: row.sold_out as boolean | null,
          });
        }
        // Günstigstes Angebot zuerst: primär nach geparstem Preis sortiert
        // (Angebote ohne erkennbaren Preis ans Ende), erkannte Ticket-
        // Varianten (Premium/Flex) als Tiebreak weiterhin hinter Standard-
        // Optionen mit demselben Preis.
        options.sort((a, b) => {
          const priceA = parsePriceEur(a.price_info);
          const priceB = parsePriceEur(b.price_info);
          if (priceA !== null && priceB !== null && priceA !== priceB) return priceA - priceB;
          if (priceA !== null && priceB === null) return -1;
          if (priceA === null && priceB !== null) return 1;
          const rank = (option: TicketOption) => ticketVariantKind(option.title, option.source_url) === null ? 0 : 1;
          return rank(a) - rank(b);
        });
        const containsVariant = options.some((option) => ticketVariantKind(option.title, option.source_url) !== null);
        // Auch reine Preisunterschiede zwischen Standard-Angeboten
        // verschiedener Quellen zählen als vergleichswürdig, nicht nur
        // erkannte Premium-/Flex-Varianten — z.B. dasselbe Ticket für
        // 46,50€ bei einer Quelle und 49,70€ bei einer anderen (per
        // Nutzer-Feedback: sollte automatisch als Bestpreis auffindbar sein,
        // statt nur den zufällig zuerst gescrapten Preis zu zeigen).
        const distinctPrices = new Set(
          options.map((o) => parsePriceEur(o.price_info)).filter((p): p is number => p !== null)
        );
        const hasPriceDifference = distinctPrices.size > 1;
        setTicketOptions((containsVariant || hasPriceDifference) && options.length > 1 ? options : []);
      }
      setLoading(false);
    }

    if (id) loadEvent();
  }, [id]);

  // Bei einem direkt geöffneten Share-Link (z.B. aus WhatsApp) ist diese
  // Seite der erste und einzige Eintrag im Navigations-Stack — router.back()
  // hätte dann nichts, wohin es zurückgehen könnte, und der native Header
  // zeigt entsprechend gar keinen Zurück-Pfeil. Deshalb hier ein eigener,
  // immer sichtbarer Button, der in dem Fall stattdessen zur Startseite geht.
  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <TouchableOpacity style={styles.backBar} onPress={goBack}>
          <Text style={styles.backBarText}>{t('event.back')}</Text>
        </TouchableOpacity>
        <ActivityIndicator size="large" color="#fff" />
      </SafeAreaView>
    );
  }

  if (!event) {
    return (
      <SafeAreaView style={styles.center}>
        <TouchableOpacity style={styles.backBar} onPress={goBack}>
          <Text style={styles.backBarText}>{t('event.back')}</Text>
        </TouchableOpacity>
        <Text style={styles.errorText}>{t('event.notFound')}</Text>
      </SafeAreaView>
    );
  }

  const hasCoords = event.latitude !== null && event.longitude !== null;
  const hasImage = Boolean(event.image_url) && !imageFailed;
  // Primäre Aktion wird als persistente Leiste am unteren Bildschirmrand
  // hervorgehoben (nach dem Vorbild von Posh's "Buy tickets"-Leiste) statt
  // als einer von fünf gleich aussehenden Buttons im Scroll-Inhalt unterzugehen.
  // Ohne Quell-URL übernimmt "In Google Maps öffnen" diese Rolle, sonst bleibt
  // es unten als normaler Sekundär-Button stehen.
  // key statt direkt des übersetzten Labels — wird weiter unten sowohl für
  // die Anzeige (übersetzt) als auch als stabiler Vergleichswert genutzt
  // (z.B. um den doppelten "In Google Maps öffnen"-Sekundärbutton zu
  // vermeiden, wenn Maps schon die primäre Aktion ist).
  const primaryAction: { key: 'ticket' | 'maps'; onPress: () => void } | null = event.source_url
    ? { key: 'ticket', onPress: () => openExternalUrl(event.source_url!) }
    : hasCoords
    ? { key: 'maps', onPress: () => openInGoogleMaps() }
    : null;

  function openInGoogleMaps() {
    if (!hasCoords) return;
    const query = [event!.location_name, event!.address]
      .filter(Boolean)
      .join(' ')
      .trim();
    const url = query
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
      : `https://www.google.com/maps/search/?api=1&query=${event!.latitude},${event!.longitude}`;
    openExternalUrl(url);
  }

  async function handleShare() {
    const result = await shareEvent(event!.title, event!.source_url);
    if (result === 'copied') {
      setShareStatus('copied');
      setTimeout(() => setShareStatus('idle'), 2000);
    }
  }

  async function submitReport() {
    if (!reportReason) return;
    setReportStatus('sending');
    const { error } = await supabase
      .from('event_reports')
      .insert({ event_id: event!.id, reason: reportReason, note: reportNote || null });
    if (error) {
      console.error('Fehler beim Melden:', error);
      setReportStatus('idle');
      return;
    }
    setReportStatus('sent');
    setTimeout(() => {
      setShowReportModal(false);
      setReportStatus('idle');
      setReportReason(null);
      setReportNote('');
    }, 1200);
  }

  return (
    <SafeAreaView style={styles.container}>
      <TouchableOpacity style={styles.backBar} onPress={goBack}>
        <Text style={styles.backBarText}>‹ Übersicht</Text>
      </TouchableOpacity>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {hasImage ? (
          <Image
            source={{ uri: event.image_url! }}
            style={styles.image}
            contentFit="cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <LinearGradient
            colors={['#2a0a4a', '#12082e', '#000000']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.imageFallback}
          />
        )}

        <View style={styles.content}>
          <View style={styles.titleRow}>
            {event.category && <Text style={styles.badge}>{categoryLabel(event.category, language)}</Text>}
            <TouchableOpacity
              style={styles.favoriteBtn}
              onPress={() => toggleFavorite(event.id)}
            >
              <Ionicons
                name={isFavorite(event.id) ? 'heart' : 'heart-outline'}
                size={16}
                color={isFavorite(event.id) ? '#ff4d6d' : '#fff'}
              />
              <Text style={styles.favoriteBtnText}>{isFavorite(event.id) ? t('event.favorited') : t('event.favorite')}</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.title}>{event.title}</Text>

          <View style={styles.infoBlock}>
            <Text style={styles.infoLabel}>{t('event.when')}</Text>
            <Text style={styles.infoValue}>
              {formatDate(event.start_date, event.start_time, language)}
            </Text>
            {event.end_date && event.end_date !== event.start_date ? (
              <Text style={styles.infoValue}>{t('event.until')} {formatEndDate(event.end_date, language)}</Text>
            ) : null}
          </View>

          {ticketOptions.length === 0 && (event.price_info || event.sold_out !== null) && (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.price')}</Text>
              <View style={styles.priceRow}>
                <Text style={styles.infoValue}>{formatPriceDisplay(event.price_info) ?? t('event.noPriceInfo')}</Text>
                {event.sold_out === true && (
                  <View style={styles.soldOutTag}>
                    <Ionicons name="close-circle" size={13} color="#ff4d4d" />
                    <Text style={styles.soldOutTagText}>{t('event.soldOut')}</Text>
                  </View>
                )}
              </View>
            </View>
          )}

          {ticketOptions.length > 0 && (() => {
            // Bestpreis-Badge nur, wenn die Optionen sich tatsächlich im
            // Preis unterscheiden (nicht bei z.B. zwei gleich teuren
            // Sitzplatzkategorien) — ticketOptions ist bereits nach Preis
            // aufsteigend sortiert, Index 0 mit bekanntem Preis ist also die
            // günstigste Option.
            const prices = ticketOptions.map((o) => parsePriceEur(o.price_info));
            const distinctPrices = new Set(prices.filter((p): p is number => p !== null));
            const cheapestIndex = distinctPrices.size > 1 ? prices.findIndex((p) => p !== null) : -1;
            return (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.ticketOptions')}</Text>
              <View style={styles.ticketOptionList}>
                {ticketOptions.map((option, index) => (
                  <TouchableOpacity
                    key={option.id}
                    style={styles.ticketOptionRow}
                    onPress={() => openExternalUrl(option.source_url)}
                  >
                    <View style={styles.ticketOptionTextWrap}>
                      <View style={styles.ticketOptionTitleRow}>
                        <Text style={styles.ticketOptionTitle}>
                          {ticketVariantKind(option.title, option.source_url)
                            ? ticketVariantLabel(option.title, option.source_url)
                            : sourceLabelFromUrl(option.source_url) ?? ticketVariantLabel(option.title, option.source_url)}
                        </Text>
                        {index === cheapestIndex && (
                          <View style={styles.bestPriceTag}>
                            <Text style={styles.bestPriceTagText}>{t('event.bestPrice')}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.ticketOptionMeta}>
                        {[formatPriceDisplay(option.price_info), option.start_time ? `${option.start_time.slice(0, 5)} Uhr` : null].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    {option.sold_out === true ? (
                      <Text style={styles.ticketOptionSoldOut}>{t('event.soldOut')}</Text>
                    ) : (
                      <Ionicons name="open-outline" size={17} color="#0af" />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            );
          })()}

          {event.location_name && (
            <TouchableOpacity
              style={styles.infoBlock}
              disabled={!hasCoords}
              onPress={() =>
                router.push({
                  pathname: '/map',
                  params: { lat: String(event.latitude), lng: String(event.longitude) },
                })
              }
            >
              <Text style={styles.infoLabel}>{t('event.where')}</Text>
              <View style={styles.locationValueRow}>
                <Text style={[styles.infoValue, hasCoords && styles.linkValue]}>{event.location_name}</Text>
                {hasCoords && <Ionicons name="location-outline" size={15} color="#0af" />}
              </View>
              {event.address && <Text style={styles.infoSubValue}>{event.address}</Text>}
            </TouchableOpacity>
          )}

          {event.subcategory && (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.genre')}</Text>
              <Text style={styles.infoValue}>{event.subcategory}</Text>
            </View>
          )}

          {artists.length > 0 && (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.artists')}</Text>
              <View style={styles.artistList}>
                {artists.map((artist) => {
                  const following = isFollowingArtist(artist.id);
                  return (
                    <View key={artist.id} style={styles.artistChip}>
                      <TouchableOpacity onPress={() => router.push(`/artist/${artist.id}`)}>
                        <Text style={styles.artistChipText}>{artist.name}</Text>
                      </TouchableOpacity>
                      {isPushSupported() && (
                        <TouchableOpacity onPress={() => toggleArtist(artist)}>
                          <Ionicons name={following ? 'notifications' : 'notifications-outline'} size={15} color="#0af" />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {event.organizer && (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.organizer')}</Text>
              <View style={styles.organizerRow}>
                <Text style={styles.infoValue}>{event.organizer}</Text>
                {isPushSupported() && (
                  <TouchableOpacity style={styles.organizerFollowBtn} onPress={() => toggleFollow(event.organizer!)}>
                    <Ionicons
                      name={isFollowing(event.organizer) ? 'notifications' : 'notifications-off-outline'}
                      size={13}
                      color="#0af"
                    />
                    <Text style={styles.organizerFollowLink}>
                      {isFollowing(event.organizer) ? t('event.following') : t('event.follow')}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity
                onPress={() => router.push({ pathname: '/', params: { search: event.organizer! } })}
              >
                <Text style={styles.organizerMoreLink}>{t('event.moreFrom')} {event.organizer} →</Text>
              </TouchableOpacity>
            </View>
          )}

          {event.description && (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.description')}</Text>
              <Text style={styles.infoValue}>{event.description}</Text>
            </View>
          )}

          {(event.category || event.organizer) && (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>{t('event.hideTitle')}</Text>
              <View style={styles.hideRow}>
                {event.category && (
                  <TouchableOpacity style={styles.hideChip} onPress={() => toggleCategory(event.category!)}>
                    <Ionicons name="eye-off-outline" size={13} color="#0af" />
                    <Text style={styles.hideChipText} numberOfLines={1}>
                      {exclusions.categories.includes(event.category)
                        ? `${categoryLabel(event.category, language)}: ${t('event.hidden')}`
                        : `${t('event.hideCategory')} „${categoryLabel(event.category, language)}“`}
                    </Text>
                  </TouchableOpacity>
                )}
                {event.organizer && (
                  <TouchableOpacity style={styles.hideChip} onPress={() => toggleOrganizer(event.organizer!)}>
                    <Ionicons name="eye-off-outline" size={13} color="#0af" />
                    <Text style={styles.hideChipText} numberOfLines={1}>
                      {exclusions.organizers.includes(event.organizer)
                        ? `${event.organizer}: ${t('event.hidden')}`
                        : `${t('event.hideOrganizer')} „${event.organizer}“`}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              <Text style={styles.hideHint}>{t('event.hideHint')}</Text>
            </View>
          )}

          {(event.source_checked_at || changes.length > 0) && (
            <View style={[styles.infoBlock, styles.qualityBlock]}>
              <View style={styles.qualityTitleRow}>
                <Ionicons name="shield-checkmark-outline" size={17} color="#0af" />
                <Text style={styles.qualityTitle}>{t('event.dataQuality')}</Text>
              </View>
              <Text style={styles.qualityLine}>{t('event.source')}: {sourceLabel(event.source_id)}</Text>
              {event.source_checked_at && (
                <Text style={styles.qualityLine}>{t('event.lastChecked')}: {formatCheckedAt(event.source_checked_at, language)}</Text>
              )}
              <Text style={styles.qualityLine}>{t('event.confirmedSources')}: {confirmingSourceCount}</Text>
              {changes.length > 0 ? (
                <Text style={styles.qualityLine}>
                  {t('event.lastChange')}: {changes[0].changed_fields.map((field) => changeFieldLabel(field, language)).join(', ')} · {formatCheckedAt(changes[0].created_at, language)}
                </Text>
              ) : (
                <Text style={styles.qualityMuted}>{t('event.noRecordedChange')}</Text>
              )}
            </View>
          )}

          <TouchableOpacity style={styles.secondaryButton} onPress={handleShare}>
            <Ionicons
              name={shareStatus === 'copied' ? 'checkmark' : 'share-social-outline'}
              size={16}
              color="#fff"
            />
            <Text style={styles.secondaryButtonText}>
              {shareStatus === 'copied' ? t('event.linkCopied') : t('event.share')}
            </Text>
          </TouchableOpacity>

          {/* "In Google Maps öffnen" nur als Sekundär-Button, wenn die
              Ticketseite bereits die primäre Aktion in der unteren Leiste
              ist — sonst würde Maps doppelt auftauchen. */}
          {hasCoords && primaryAction?.key !== 'maps' && (
            <TouchableOpacity style={styles.secondaryButton} onPress={openInGoogleMaps}>
              <Ionicons name="map-outline" size={16} color="#fff" />
              <Text style={styles.secondaryButtonText}>{t('event.openInGoogleMaps')}</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() =>
              addEventToCalendar({
                id: event.id,
                title: event.title,
                description: event.description,
                start_date: event.start_date,
                start_time: event.start_time,
                location_name: event.location_name,
                address: event.address,
                source_url: event.source_url,
              })
            }
          >
            <Ionicons name="calendar-outline" size={16} color="#fff" />
            <Text style={styles.secondaryButtonText}>{t('event.saveToCalendar')}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.reportButton} onPress={() => setShowReportModal(true)}>
            <Ionicons name="flag-outline" size={13} color="#666" />
            <Text style={styles.reportButtonText}>{t('event.reportError')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {primaryAction && (
        <View style={[styles.primaryActionBar, { paddingBottom: 16 + insets.bottom }]}>
          <TouchableOpacity style={styles.primaryActionButton} onPress={primaryAction.onPress}>
            <Text style={styles.primaryActionButtonText}>
              {t(primaryAction.key === 'ticket' ? 'event.ticketPage' : 'event.openInGoogleMaps')}
              {primaryAction.key === 'ticket' && event.price_info ? ` · ${formatPriceDisplay(event.price_info)}` : ''}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <Modal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowReportModal(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.modalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>{t('event.reportModalTitle')}</Text>

            {reportStatus === 'sent' ? (
              <Text style={styles.reportSentText}>{t('event.reportSent')}</Text>
            ) : (
              <>
                <View style={styles.reasonWrap}>
                  {REPORT_REASONS.map((r) => (
                    <TouchableOpacity
                      key={r.value}
                      style={[styles.reasonChip, reportReason === r.value && styles.reasonChipActive]}
                      onPress={() => setReportReason(r.value)}
                    >
                      <Text style={[styles.reasonChipText, reportReason === r.value && styles.reasonChipTextActive]}>
                        {t(r.labelKey)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={styles.reportInput}
                  placeholder={t('event.reportNotePlaceholder')}
                  placeholderTextColor="#8a8a8a"
                  value={reportNote}
                  onChangeText={setReportNote}
                  multiline
                />
                <View style={styles.modalButtonRow}>
                  <TouchableOpacity
                    style={styles.modalSecondaryButton}
                    onPress={() => setShowReportModal(false)}
                  >
                    <Text style={styles.modalSecondaryButtonText}>{t('event.cancel')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalCloseButton, !reportReason && styles.modalCloseButtonDisabled]}
                    disabled={!reportReason || reportStatus === 'sending'}
                    onPress={submitReport}
                  >
                    <Text style={styles.modalCloseButtonText}>
                      {reportStatus === 'sending' ? '...' : t('event.report')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  scrollContent: { paddingBottom: 100 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' },
  errorText: { color: '#888', fontSize: 15 },
  backBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backBarText: { color: '#0af', fontSize: 15, fontWeight: '600' },
  image: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#141414' },
  imageFallback: { width: '100%', aspectRatio: 3 },
  content: { padding: 16 },
  badge: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5fd4ff',
    textTransform: 'uppercase',
    backgroundColor: 'rgba(0,170,255,0.14)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 8,
    alignSelf: 'flex-start',
    overflow: 'hidden',
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  favoriteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  favoriteBtnText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  title: { fontSize: 29, fontWeight: '800', color: '#fff', marginBottom: 20, lineHeight: 34 },
  infoBlock: {
    paddingBottom: 16,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  infoLabel: { fontSize: 12, color: '#8f8f8f', textTransform: 'uppercase', marginBottom: 4 },
  infoValue: { fontSize: 16, color: '#fff' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  soldOutTag: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  soldOutTagText: { color: '#ff4d4d', fontSize: 13, fontWeight: '700' },
  ticketOptionList: { gap: 8 },
  ticketOptionRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#141414', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
  },
  ticketOptionTextWrap: { flex: 1 },
  ticketOptionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  bestPriceTag: { backgroundColor: '#83d7a0', borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  bestPriceTagText: { color: '#0a2e18', fontSize: 10, fontWeight: '800' },
  ticketOptionTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  ticketOptionMeta: { color: '#83d7a0', fontSize: 12, marginTop: 3 },
  ticketOptionSoldOut: { color: '#ff4d4d', fontSize: 12, fontWeight: '700' },
  organizerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hideRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  hideChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%',
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: '#1f3a4a',
  },
  hideChipText: { fontSize: 12.5, color: '#0af', fontWeight: '600', flexShrink: 1 },
  hideHint: { fontSize: 11.5, color: '#777', marginTop: 8 },
  organizerFollowBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  organizerFollowLink: { fontSize: 13, color: '#0af', fontWeight: '600' },
  organizerMoreLink: { fontSize: 13, color: '#0af', fontWeight: '600', marginTop: 6 },
  artistList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  artistChip: {
    flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#141414',
    borderWidth: 1, borderColor: '#273846', borderRadius: 18, paddingHorizontal: 11, paddingVertical: 8,
  },
  artistChipText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  qualityBlock: { backgroundColor: '#0b151c', borderRadius: 12, padding: 14, borderBottomWidth: 0 },
  qualityTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 9 },
  qualityTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  qualityLine: { color: '#b7c5cc', fontSize: 12, lineHeight: 19 },
  qualityMuted: { color: '#6f8088', fontSize: 12, marginTop: 3 },
  linkValue: { color: '#0af', fontWeight: '600' },
  locationValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  infoSubValue: { fontSize: 14, color: '#999', marginTop: 2 },
  button: {
    backgroundColor: '#0af',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  buttonText: { color: '#000', fontWeight: '700', fontSize: 15 },
  secondaryButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#141414',
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 10,
  },
  secondaryButtonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  primaryActionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    backgroundColor: 'rgba(0,0,0,0.85)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  primaryActionButton: {
    backgroundColor: '#0af',
    borderRadius: 30,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: '#0af',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 4,
  },
  primaryActionButtonText: { color: '#000', fontWeight: '800', fontSize: 16 },
  reportButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 18,
    paddingVertical: 8,
  },
  reportButtonText: { color: '#8f8f8f', fontWeight: '600', fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#0a0a0a',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    paddingBottom: 24,
  },
  modalTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 14 },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  reasonChip: {
    backgroundColor: '#141414',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  reasonChipActive: { backgroundColor: '#0af' },
  reasonChipText: { color: '#999', fontSize: 13, fontWeight: '600' },
  reasonChipTextActive: { color: '#000' },
  reportInput: {
    backgroundColor: '#141414',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#fff',
    fontSize: 16,
    minHeight: 70,
    textAlignVertical: 'top',
    marginBottom: 14,
  },
  reportSentText: { color: '#7cd992', fontSize: 16, fontWeight: '600', textAlign: 'center', paddingVertical: 20 },
  modalButtonRow: { flexDirection: 'row', gap: 10 },
  modalSecondaryButton: {
    flex: 1,
    backgroundColor: '#141414',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalSecondaryButtonText: { color: '#999', fontWeight: '600' },
  modalCloseButton: {
    flex: 1,
    backgroundColor: '#0af',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalCloseButtonDisabled: { backgroundColor: '#0af6' },
  modalCloseButtonText: { color: '#000', fontWeight: '700' },
});
