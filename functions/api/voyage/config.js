import { json } from '../../../lib/notion.js';

export const onRequestGet = ({ env }) => json({ liffId: env.VOYAGE_LIFF_ID || '' });
