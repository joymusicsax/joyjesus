import { handle, json } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { listSeries, seriesWeek } from '../../../lib/voyage-series.js';

export const onRequestGet = handle(async ({ env, request }) => {
  await memberIdentity(env, request);
  const thread = new URL(request.url).searchParams.get('week');
  return json(thread ? { week: await seriesWeek(env, thread) } : { series: await listSeries(env) });
});
