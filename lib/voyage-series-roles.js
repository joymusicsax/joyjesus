// 主題討論頁的「會前禱告／聚會司會／主題主講」：成員點擊認領 → 督導確認 → 寫進該週「團契內容」的禱告／主持／主講欄。
// 寫進欄位之後，聚會日過了系統本來就會自動算 xp（主講 30、司會 20、禱告 10）。
// 等待確認的認領存成 voyage:claim:<週次列 id>:<角色>:<成員 id> 紀錄。
import { DB, HttpError, P, W, id, isSupervisor, notion, queryAll, todayTW, updatePage } from './notion.js';
import { decode, persist, records, titled } from './voyage-community.js';
import { notifyMember } from './voyage-mail.js';
import { seriesWeek } from './voyage-series.js';

export const ROLES = {
  prayer: { label: '會前禱告', prop: '禱告' },
  host: { label: '聚會司會', prop: '主持' },
  speaker: { label: '主題主講', prop: '主講' },
};
const memberId = /^[a-f\d]{32}$/;
const claimPrefix = (eventId, role = '') => 'voyage:claim:' + eventId + ':' + (role ? role + ':' : '');

async function memberNames(env, ids) {
  const names = {};
  await Promise.all([...new Set(ids)].map(async memberPage => {
    const page = await notion(env, 'pages/' + memberPage, null, 'GET').catch(() => null);
    names[memberPage] = page ? P.title(page, '暱稱') : '';
  }));
  return names;
}

async function openClaims(env, eventId, role) {
  const result = await records(env, titled('starts_with', claimPrefix(eventId, role)), null, 20);
  return result.results.flatMap(page => { const row = decode(page); return row?.owner ? [{ page, row }] : []; });
}

const drop = (env, page) => notion(env, 'pages/' + id(page), { archived: true }, 'PATCH');

// 這一週三個角色的現況：已確認的人、等待確認的人、我自己的狀態
export async function seriesRoles(env, me, thread) {
  const week = await seriesWeek(env, thread);
  if (!week.eventId) return { roles: null };
  const [row, claims] = await Promise.all([
    notion(env, 'pages/' + week.eventId, null, 'GET'),
    openClaims(env, week.eventId),
  ]);
  const names = await memberNames(env, [...Object.values(ROLES).flatMap(role => P.rel(row, role.prop)), ...claims.map(claim => claim.row.owner)]);
  return {
    locked: week.date < todayTW(),
    canApprove: isSupervisor(me.member),
    roles: Object.entries(ROLES).map(([key, role]) => {
      const holders = P.rel(row, role.prop);
      const pending = claims.find(claim => claim.row.role === key);
      return {
        key, label: role.label,
        holders: holders.map(holder => ({ id: holder, name: names[holder] || '成員' })),
        pending: pending ? { id: pending.row.owner, name: names[pending.row.owner] || pending.row.author || '成員' } : null,
        mine: holders.includes(me.id) ? 'holder' : pending?.row.owner === me.id ? 'pending' : null,
      };
    }),
  };
}

async function supervisors(env) {
  const members = await queryAll(env, DB.members, {});
  return members.filter(isSupervisor).map(id);
}

// action: claim 認領 / release 取消自己的認領或卸任 / approve 督導確認 / reject 督導退回 / clear 督導移除已確認的人
export async function changeRole(env, me, input) {
  const role = ROLES[input?.role];
  const action = input?.action;
  if (!role || !['claim', 'release', 'approve', 'reject', 'clear'].includes(action)) throw new HttpError(400, '不認得這個動作。');
  const week = await seriesWeek(env, input.thread);
  if (!week.eventId) throw new HttpError(400, '這個系列的角色還不能認領。');
  const supervisor = isSupervisor(me.member);
  const locked = week.date < todayTW();
  const row = await notion(env, 'pages/' + week.eventId, null, 'GET');
  const holders = P.rel(row, role.prop);
  const claims = await openClaims(env, week.eventId, input.role);
  const setHolders = list => updatePage(env, week.eventId, { [role.prop]: W.rel(list) });
  const what = week.date.slice(5).replace('-', '/') + ' 的' + role.label;

  if (action === 'claim') {
    if (locked) throw new HttpError(403, '這場聚會已經結束，不能認領了。');
    if (holders.length) throw new HttpError(409, '這個角色已經有人了。');
    if (claims.some(claim => claim.row.owner !== me.id)) throw new HttpError(409, '已經有人認領，正在等督導確認。');
    if (!claims.length) {
      await persist(env, claimPrefix(week.eventId, input.role) + me.id, { owner: me.id, author: me.name, role: input.role, eventId: week.eventId, thread: input.thread, date: week.date });
      for (const boss of (await supervisors(env)).filter(boss => boss !== me.id)) {
        await notifyMember(env, boss, me.name + ' 認領了 ' + what + '，請到聚會消息的主題討論頁確認。');
      }
    }
    return { ok: true };
  }
  if (action === 'release') {
    const own = claims.find(claim => claim.row.owner === me.id);
    if (own) { await drop(env, own.page); return { ok: true }; }
    if (!holders.includes(me.id)) throw new HttpError(404, '你沒有認領這個角色。');
    if (locked && !supervisor) throw new HttpError(403, '聚會已經結束，要調整請找督導。');
    await setHolders(holders.filter(holder => holder !== me.id));
    return { ok: true };
  }
  if (!supervisor) throw new HttpError(403, '只有督導可以確認或調整。');
  const target = String(input.memberId || '');
  if (!memberId.test(target)) throw new HttpError(400, '找不到這位成員。');
  if (action === 'clear') {
    await setHolders(holders.filter(holder => holder !== target));
    return { ok: true };
  }
  const claim = claims.find(entry => entry.row.owner === target);
  if (!claim) throw new HttpError(404, '這個認領已經不存在了。');
  await drop(env, claim.page);
  if (action === 'approve') {
    await setHolders([...new Set([...holders, target])]);
    await notifyMember(env, target, '督導已確認你擔任 ' + what + '，謝謝你的服事。');
  } else {
    await notifyMember(env, target, what + ' 的認領這次沒有通過，如果有疑問請聯絡督導。');
  }
  return { ok: true };
}
