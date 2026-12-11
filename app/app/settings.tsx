import { useState, Children, cloneElement, isValidElement } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Switch, SafeAreaView, ScrollView, ActivityIndicator, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { registerStrings, useTranslation } from '../lib/strings';
import { usePushEnabled } from '../lib/pushNotifications';
import { useShowFeaturedCarousel } from '../lib/imagePreferences';
import { useEventViewMode } from '../lib/eventViewMode';
import { useReminderSettings } from '../lib/reminderSettings';
import { useSavedSearches } from '../lib/savedSearches';
import { useFollowedOrganizers } from '../lib/followedOrganizers';
import { requestSettingsAction } from '../lib/settingsActions';
import FeedbackButton from '../components/FeedbackButton';
import LocationPickerModal, { formatLocationPreference } from '../components/LocationPickerModal';
import { useLocationPreference } from '../lib/locationPreference';
import { useExclusions } from '../lib/exclusions';
import { categoryLabel } from '../lib/eventCategories';

registerStrings({
  'settings.title': { de: 'Einstellungen', en: 'Settings' },
  'settings.back': { de: 'Übersicht', en: 'Overview' },
  'settings.appearance': { de: 'Darstellung', en: 'Appearance' },
  'settings.language': { de: 'Sprache', en: 'Language' },
  'settings.languageDe': { de: 'Deutsch', en: 'German' },
  'settings.languageEn': { de: 'Englisch', en: 'English' },
  'settings.featuredCarousel': { de: 'Bildkacheln „Empfohlen für dich"', en: 'Image tiles "Recommended for you"' },
  'settings.eventView': { de: 'Ansicht der Eventliste', en: 'Event list view' },
  'settings.eventViewCompact': { de: 'Kompakt', en: 'Compact' },
  'settings.eventViewCards': { de: 'Bildkarten', en: 'Image cards' },
  'settings.notifications': { de: 'Benachrichtigungen', en: 'Notifications' },
  'settings.push': { de: 'Push-Benachrichtigungen', en: 'Push notifications' },
  'settings.reminder': { de: 'Erinnerungszeitpunkt', en: 'Reminder timing' },
  'settings.followedOrganizers': { de: 'Gefolgte Veranstalter', en: 'Followed organizers' },
  'settings.followedOrganizersEmpty': {
    de: 'Du folgst noch keinem Veranstalter — auf einer Eventseite über den Namen des Veranstalters folgen.',
    en: "You're not following any organizers yet — follow one from an event page via the organizer's name.",
  },
  'settings.unfollow': { de: 'Entfolgen', en: 'Unfollow' },
  'settings.mySearches': { de: 'Meine Suchen', en: 'My searches' },
  'settings.locationSection': { de: 'Standort', en: 'Location' },
  'settings.location': { de: 'Standort für „Nähe"', en: 'Location for "Nearby"' },
  'settings.locationUnset': { de: 'Nicht festgelegt', en: 'Not set' },
  'settings.savedSearches': { de: 'Gespeicherte Suchen', en: 'Saved searches' },
  'settings.feedbackAndData': { de: 'Feedback & Daten', en: 'Feedback & data' },
  'settings.feedback': { de: 'Feedback geben', en: 'Send feedback' },
  'settings.refresh': { de: 'Events aktualisieren', en: 'Refresh events' },
  'settings.hideSection': { de: 'Ausblenden', en: 'Hide' },
  'settings.hideKids': { de: 'Kinderprogramm ausblenden', en: 'Hide kids & family events' },
  'settings.hidden': { de: 'Ausgeblendet', en: 'Hidden' },
  'settings.hiddenEmpty': {
    de: 'Noch nichts ausgeblendet — auf einer Eventseite Kategorie oder Veranstalter ausblenden oder hier ein Stichwort eingeben.',
    en: 'Nothing hidden yet — hide a category or organizer from an event page, or enter a keyword here.',
  },
  'settings.hideKeywordPlaceholder': { de: 'Stichwort im Titel, z.B. „Schlager“', en: 'Keyword in title, e.g. "tribute"' },
  'settings.hideAdd': { de: 'Hinzufügen', en: 'Add' },
  'settings.hideShow': { de: 'Wieder zeigen', en: 'Show again' },
  'settings.hideCategory': { de: 'Kategorie', en: 'Category' },
  'settings.hideOrganizer': { de: 'Veranstalter', en: 'Organizer' },
  'settings.hideKeyword': { de: 'Stichwort', en: 'Keyword' },
});

// Entfernt die untere Trennlinie der jeweils letzten sichtbaren Zeile pro
// Gruppe — React Native kennt kein CSS-:last-child, konditional
// eingeblendete Zeilen (z.B. Erinnerungszeitpunkt nur bei aktiviertem Push)
// verschieben aber, welche Zeile "die letzte" ist.
function SettingsGroup({ children }: { children: React.ReactNode }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      {items.map((child, i) =>
        i === items.length - 1 ? cloneElement(child as React.ReactElement<{ last?: boolean }>, { last: true }) : child
      )}
    </View>
  );
}

function SettingsRow({
  icon,
  label,
  value,
  badge,
  onPress,
  disabled,
  right,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  badge?: number;
  onPress?: () => void;
  disabled?: boolean;
  right?: React.ReactNode;
  last?: boolean;
}) {
  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper style={[styles.row, last && styles.rowLast]} onPress={onPress} disabled={disabled}>
      <Ionicons name={icon} size={19} color="#999" style={styles.rowIcon} />
      <Text style={styles.rowLabel} numberOfLines={1}>{label}</Text>
      {value && <Text style={styles.rowValue}>{value}</Text>}
      {typeof badge === 'number' && badge > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
      {right ?? (onPress && <Ionicons name="chevron-forward" size={16} color="#555" />)}
    </Wrapper>
  );
}

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((opt) => (
        <TouchableOpacity
          key={opt.key}
          style={[styles.segment, value === opt.key && styles.segmentActive]}
          onPress={() => onChange(opt.key)}
        >
          <Text style={[styles.segmentText, value === opt.key && styles.segmentTextActive]} numberOfLines={1}>
            {opt.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { t, language, toggleLanguage } = useTranslation();
  const { pushEnabled, pushBusy, togglePush } = usePushEnabled();
  const { showFeaturedCarousel, setShowFeaturedCarousel } = useShowFeaturedCarousel();
  const { viewMode, setViewMode } = useEventViewMode();
  const { offsetsMinutes: reminderOffsets } = useReminderSettings();
  const { savedSearches } = useSavedSearches();
  const { followedOrganizers, toggleFollow } = useFollowedOrganizers();
  const [showOrganizers, setShowOrganizers] = useState(false);
  const [refreshRequested, setRefreshRequested] = useState(false);
  const { preference: locationPreference, setPreference: setLocationPreference } = useLocationPreference();
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const { exclusions, setKids, toggleCategory, toggleOrganizer, addKeyword, removeKeyword } = useExclusions();
  const [showHidden, setShowHidden] = useState(false);
  const [keyword, setKeyword] = useState('');
  const hiddenItems = [
    ...exclusions.categories.map((c) => ({ key: `c:${c}`, kind: t('settings.hideCategory'), label: categoryLabel(c, language), remove: () => toggleCategory(c) })),
    ...exclusions.organizers.map((o) => ({ key: `o:${o}`, kind: t('settings.hideOrganizer'), label: o, remove: () => toggleOrganizer(o) })),
    ...exclusions.keywords.map((k) => ({ key: `k:${k}`, kind: t('settings.hideKeyword'), label: k, remove: () => removeKeyword(k) })),
  ];

  // Zurück zur Eventliste, die die Aktion ausführt — per back(), wenn sie im
  // Hintergrund lebt, sonst (Aufruf von einem Venue-Tab oder nach Reload auf
  // /settings) per replace('/'), wo sie die vorgemerkte Aktion abholt.
  function leaveWithAction(action: 'refresh' | 'open-reminder' | 'open-saved-searches') {
    const delivered = requestSettingsAction(action);
    if (delivered && router.canGoBack()) router.back();
    else router.replace('/');
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('settings.back')}>
          <Ionicons name="chevron-back" size={26} color="#0af" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('settings.title')}</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.sectionLabel}>{t('settings.appearance')}</Text>
        <SettingsGroup>
          <SettingsRow
            icon="language-outline"
            label={t('settings.language')}
            value={language === 'de' ? t('settings.languageDe') : t('settings.languageEn')}
            onPress={toggleLanguage}
          />
          <SettingsRow
            icon="image-outline"
            label={t('settings.featuredCarousel')}
            right={
              <Switch
                value={showFeaturedCarousel}
                onValueChange={setShowFeaturedCarousel}
                trackColor={{ false: '#333', true: '#0af' }}
                thumbColor="#fff"
              />
            }
          />
          <SettingsRow
            icon="images-outline"
            label={t('settings.eventView')}
            right={
              <SegmentedControl
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { key: 'compact', label: t('settings.eventViewCompact') },
                  { key: 'cards', label: t('settings.eventViewCards') },
                ]}
              />
            }
          />
        </SettingsGroup>

        <Text style={styles.sectionLabel}>{t('settings.notifications')}</Text>
        <SettingsGroup>
          <SettingsRow
            icon={pushEnabled ? 'notifications' : 'notifications-off-outline'}
            label={t('settings.push')}
            disabled={pushBusy}
            right={
              pushBusy ? (
                <ActivityIndicator size="small" color="#999" />
              ) : (
                <Switch
                  value={pushEnabled}
                  onValueChange={togglePush}
                  trackColor={{ false: '#333', true: '#0af' }}
                  thumbColor="#fff"
                />
              )
            }
          />
          {pushEnabled && (
            <SettingsRow
              icon="time-outline"
              label={t('settings.reminder')}
              badge={reminderOffsets.length}
              onPress={() => leaveWithAction('open-reminder')}
            />
          )}
          <SettingsRow
            icon="people-outline"
            label={t('settings.followedOrganizers')}
            badge={followedOrganizers.length}
            onPress={() => setShowOrganizers((v) => !v)}
            right={<Ionicons name={showOrganizers ? 'chevron-up' : 'chevron-forward'} size={16} color="#555" />}
          />
        </SettingsGroup>
        {showOrganizers && (
          <View style={styles.organizerList}>
            {followedOrganizers.length === 0 ? (
              <Text style={styles.emptyHint}>{t('settings.followedOrganizersEmpty')}</Text>
            ) : (
              followedOrganizers.map((name) => (
                <View key={name} style={styles.organizerRow}>
                  <Text style={styles.organizerName} numberOfLines={1}>{name}</Text>
                  <TouchableOpacity onPress={() => toggleFollow(name)}>
                    <Text style={styles.organizerUnfollow}>{t('settings.unfollow')}</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}

        <Text style={styles.sectionLabel}>{t('settings.hideSection')}</Text>
        <SettingsGroup>
          <SettingsRow
            icon="happy-outline"
            label={t('settings.hideKids')}
            right={
              <Switch
                value={exclusions.kids}
                onValueChange={setKids}
                trackColor={{ false: '#333', true: '#0af' }}
                thumbColor="#fff"
              />
            }
          />
          <SettingsRow
            icon="eye-off-outline"
            label={t('settings.hidden')}
            badge={hiddenItems.length}
            onPress={() => setShowHidden((v) => !v)}
            right={<Ionicons name={showHidden ? 'chevron-up' : 'chevron-forward'} size={16} color="#555" />}
          />
        </SettingsGroup>
        {showHidden && (
          <View style={styles.organizerList}>
            <View style={styles.keywordRow}>
              <TextInput
                style={styles.keywordInput}
                value={keyword}
                onChangeText={setKeyword}
                placeholder={t('settings.hideKeywordPlaceholder')}
                placeholderTextColor="#666"
                returnKeyType="done"
                onSubmitEditing={() => { addKeyword(keyword); setKeyword(''); }}
              />
              <TouchableOpacity
                disabled={!keyword.trim()}
                onPress={() => { addKeyword(keyword); setKeyword(''); }}
              >
                <Text style={[styles.keywordAdd, !keyword.trim() && { opacity: 0.4 }]}>{t('settings.hideAdd')}</Text>
              </TouchableOpacity>
            </View>
            {hiddenItems.length === 0 ? (
              <Text style={styles.emptyHint}>{t('settings.hiddenEmpty')}</Text>
            ) : (
              hiddenItems.map((item) => (
                <View key={item.key} style={styles.organizerRow}>
                  <Text style={styles.organizerName} numberOfLines={1}>
                    <Text style={styles.hiddenKind}>{item.kind}: </Text>{item.label}
                  </Text>
                  <TouchableOpacity onPress={item.remove}>
                    <Text style={styles.showAgain}>{t('settings.hideShow')}</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}

        <Text style={styles.sectionLabel}>{t('settings.locationSection')}</Text>
        <SettingsGroup>
          <SettingsRow
            icon="location-outline"
            label={t('settings.location')}
            value={formatLocationPreference(locationPreference, t) ?? t('settings.locationUnset')}
            onPress={() => setShowLocationPicker(true)}
          />
        </SettingsGroup>
        {/* Hier nur die Quelle merken, ohne GPS anzufragen — die Abfrage
            passiert erst beim Antippen von "Nähe" bzw. auf der Karte. */}
        <LocationPickerModal
          visible={showLocationPicker}
          onClose={() => setShowLocationPicker(false)}
          onUseGps={() => {
            setLocationPreference({ mode: 'gps' });
            setShowLocationPicker(false);
          }}
          onUsePostalCode={(location) => {
            setLocationPreference({ mode: 'postalCode', ...location });
            setShowLocationPicker(false);
          }}
          onClear={() => {
            setLocationPreference(null);
            setShowLocationPicker(false);
          }}
          preference={locationPreference}
        />

        <Text style={styles.sectionLabel}>{t('settings.mySearches')}</Text>
        <SettingsGroup>
          <SettingsRow
            icon="bookmark-outline"
            label={t('settings.savedSearches')}
            badge={savedSearches.length}
            onPress={() => leaveWithAction('open-saved-searches')}
          />
        </SettingsGroup>

        <Text style={styles.sectionLabel}>{t('settings.feedbackAndData')}</Text>
        <SettingsGroup>
          <FeedbackButton
            renderTrigger={(onPress) => (
              <SettingsRow icon="chatbubble-ellipses-outline" label={t('settings.feedback')} onPress={onPress} />
            )}
          />
          <SettingsRow
            icon="refresh-outline"
            label={t('settings.refresh')}
            disabled={refreshRequested}
            onPress={() => {
              setRefreshRequested(true);
              leaveWithAction('refresh');
            }}
            right={refreshRequested ? <ActivityIndicator size="small" color="#999" /> : undefined}
          />
        </SettingsGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 8, paddingVertical: 10,
  },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  body: { padding: 16, paddingBottom: 40 },
  sectionLabel: {
    color: '#888', fontSize: 12, fontWeight: '700', letterSpacing: 0.5,
    textTransform: 'uppercase', marginTop: 20, marginBottom: 8, marginLeft: 4,
  },
  group: { backgroundColor: '#141414', borderRadius: 14, borderWidth: 1, borderColor: '#1f1f1f', overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 13,
    borderBottomWidth: 1, borderBottomColor: '#1f1f1f',
  },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: { width: 20 },
  rowLabel: { flex: 1, color: '#fff', fontSize: 14.5, fontWeight: '600' },
  rowValue: { color: '#999', fontSize: 13 },
  badge: { backgroundColor: '#fff', borderRadius: 9, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#000', fontSize: 11, fontWeight: '800' },
  organizerList: { backgroundColor: '#0e0e0e', borderRadius: 12, marginTop: 6, padding: 10, gap: 8 },
  emptyHint: { color: '#8f8f8f', fontSize: 12.5, lineHeight: 18, padding: 4 },
  organizerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  organizerName: { flex: 1, color: '#ddd', fontSize: 13.5 },
  organizerUnfollow: { color: '#ff6b6b', fontSize: 12.5, fontWeight: '700' },
  hiddenKind: { color: '#888' },
  showAgain: { color: '#0af', fontSize: 12.5, fontWeight: '700' },
  keywordRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  keywordInput: {
    flex: 1, color: '#fff', fontSize: 13.5, backgroundColor: '#141414', borderRadius: 9,
    borderWidth: 1, borderColor: '#1f1f1f', paddingHorizontal: 10, paddingVertical: 8,
  },
  keywordAdd: { color: '#0af', fontSize: 13, fontWeight: '700' },
  segmented: { flexDirection: 'row', backgroundColor: '#000', borderRadius: 9, padding: 2, gap: 2 },
  segment: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7 },
  segmentActive: { backgroundColor: '#0af' },
  segmentText: { color: '#999', fontSize: 12, fontWeight: '700' },
  segmentTextActive: { color: '#000' },
});
