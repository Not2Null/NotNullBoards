// The language of this browser tab, for code outside React (stores, the API client). The provider keeps it current.
// Never call tr() while rendering: on the server one process serves every language. Components use useT().
import { translator, type Translator } from './core.ts';
import type { Locale } from './locale.ts';

let active: Translator = translator('en');

export function setActiveLocale(locale: Locale) {
  if (active.locale !== locale) active = translator(locale);
}
export const activeTranslator = () => active;
export const tr: Translator['t'] = (key, ...args) => active.t(key, ...args);
