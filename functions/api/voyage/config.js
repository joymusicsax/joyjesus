import { json } from '../../../lib/notion.js';

const existingLiff = new Map([
  ['dev', '2012557387-XkSSWmOo'],
  ['review', '2012557388-CLcYFPrM'],
  ['published', '2012557389-Jfp3TUw4'],
]);

export const onRequestGet = ({ env, request }) => {
  const url = new URL(request.url);
  const production = url.hostname === 'joyjesus-web.pages.dev';
  const mode = url.searchParams.get('env');
  const liffId = production
    ? (existingLiff.get(mode) || existingLiff.get('published'))
    : (env.VOYAGE_LIFF_ID || '');
  return json({ liffId });
};
