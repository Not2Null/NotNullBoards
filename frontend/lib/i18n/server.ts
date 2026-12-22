// The language of one request, for server components.
import { cookies, headers } from 'next/headers';
import { translator } from './core';
import { LOCALE_COOKIE, pickLocale } from './locale';

export async function getLocale() {
  return pickLocale((await cookies()).get(LOCALE_COOKIE)?.value, (await headers()).get('accept-language'));
}
export async function getT() {
  return translator(await getLocale());
}
