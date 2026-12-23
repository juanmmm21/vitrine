// Tema e idioma. Se guardan si el navegador deja; si no, duran lo que la visita.

import { pickLanguage, type Language } from './text';

const THEME = 'vitrine.theme';
const LANGUAGE = 'vitrine.language';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.warn(`vitrine: no se puede leer ${key}`, error);
    return null;
  }
}

function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`vitrine: no se puede guardar ${key}`, error);
  }
}

export function storedLanguage(): Language {
  return pickLanguage(read(LANGUAGE), navigator.languages);
}

export function saveLanguage(language: Language): void {
  save(LANGUAGE, language);
}

export function toggleTheme(): void {
  const root = document.documentElement;
  const current =
    root.dataset.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const next = current === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  save(THEME, next);
}
