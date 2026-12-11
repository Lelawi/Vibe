import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

// Dauerhaft ausgeblendete Inhalte (Nutzerwunsch 11.12.2026: z.B. Kinderprogramm
// nie sehen). Anders als die Filter (reiner useState, pro Sitzung) gilt das
// überall — Liste, „Empfohlen“-Karussell, Karte — bis man es in den
// Einstellungen wieder entfernt. Gleiches lokal-first Muster wie
// followedOrganizers.ts (kein Login, siehe CLAUDE.md).
const STORAGE_KEY = 'vibe:exclusions';

export type Exclusions = {
  /** Vorlage „Kinderprogramm“: Kategorie Familie & Kinder + typische Titelwörter */
  kids: boolean;
  categories: string[];
  organizers: string[];
  /** Teilwörter im Titel, ohne Groß-/Kleinschreibung */
  keywords: string[];
};

const EMPTY: Exclusions = { kids: false, categories: [], organizers: [], keywords: [] };

// Nur Titel/Kategorie, nicht die Beschreibung — dort steht oft „auch für
// Kinder geeignet“ bei ganz normalen Events. Wortanfänge statt beliebiger
// Teilstrings, wo ein Wort auch mitten in anderen vorkommt.
const KIDS_CATEGORIES = ['familie & kinder', 'kinder', 'familie', 'kinder & familie', 'kids'];
// Bewusst ohne „Baby“/„Kid“ (Babymetal, Kid Rock) und „Mitmach“ (auch Erwachsenen-Workshops).
const KIDS_TITLE = /(^|[^a-zäöüß])(kinder|kids\b|familien|puppen(theater|spiel|bühne)|kasperl|marionett|krabbel|kita\b)/i;

let cache: Exclusions | null = null;
const listeners = new Set<(ex: Exclusions) => void>();

async function load(): Promise<Exclusions> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    cache = raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache!;
}

/** Für Aufrufer außerhalb von React (z.B. Karte beim Laden) */
export const loadExclusions = load;

async function persist(next: Exclusions) {
  cache = next;
  listeners.forEach((l) => l(next));
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[exclusions] Speichern fehlgeschlagen', err);
  }
}

async function update(change: (ex: Exclusions) => Exclusions) {
  await persist(change(await load()));
}

const toggleIn = (list: string[], value: string) =>
  list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

type Excludable = {
  title: string;
  category: string | null;
  subcategory?: string | null;
  organizer?: string | null;
};

export function isExcluded(e: Excludable, ex: Exclusions): boolean {
  const category = (e.category ?? '').toLowerCase();
  const sub = (e.subcategory ?? '').toLowerCase();
  if (ex.kids && (KIDS_CATEGORIES.includes(category) || KIDS_CATEGORIES.includes(sub) || KIDS_TITLE.test(e.title))) {
    return true;
  }
  if (e.category && ex.categories.includes(e.category)) return true;
  if (e.organizer && ex.organizers.includes(e.organizer)) return true;
  if (ex.keywords.length) {
    const title = e.title.toLowerCase();
    if (ex.keywords.some((k) => title.includes(k.toLowerCase()))) return true;
  }
  return false;
}

export function exclusionCount(ex: Exclusions): number {
  return (ex.kids ? 1 : 0) + ex.categories.length + ex.organizers.length + ex.keywords.length;
}

export function useExclusions() {
  const [exclusions, setExclusions] = useState<Exclusions>(cache ?? EMPTY);

  useEffect(() => {
    let mounted = true;
    load().then((ex) => {
      if (mounted) setExclusions(ex);
    });
    const listener = (ex: Exclusions) => setExclusions(ex);
    listeners.add(listener);
    return () => {
      mounted = false;
      listeners.delete(listener);
    };
  }, []);

  return {
    exclusions,
    setKids: (on: boolean) => update((ex) => ({ ...ex, kids: on })),
    toggleCategory: (c: string) => update((ex) => ({ ...ex, categories: toggleIn(ex.categories, c) })),
    toggleOrganizer: (o: string) => update((ex) => ({ ...ex, organizers: toggleIn(ex.organizers, o) })),
    addKeyword: (k: string) => {
      const word = k.trim();
      if (!word) return;
      update((ex) =>
        ex.keywords.some((x) => x.toLowerCase() === word.toLowerCase()) ? ex : { ...ex, keywords: [...ex.keywords, word] }
      );
    },
    removeKeyword: (k: string) => update((ex) => ({ ...ex, keywords: ex.keywords.filter((x) => x !== k) })),
  };
}
