// Bank connection alerts: a notification when a bank needs you to sign in again, is about to
// disconnect, or has quietly stopped updating. Each problem notifies once; when the bank is
// healthy again it's forgotten, so a later problem notifies again.
import { settingsFor, inQuietHours, sendToUser } from './notify.js';
import { plaidRequest } from './plaid.js';

const HOUR = 3600000, DAY = 24 * HOUR;
// Plaid checks a bank one to four times a day, so two days without a good check isn't normal
export const STALE_MS = 48 * HOUR;
const EXPIRING_MS = 7 * DAY;
const REVOKED = new Set(['USER_PERMISSION_REVOKED', 'USER_ACCOUNT_REVOKED']);
const ENDING = new Set(['PENDING_DISCONNECT', 'PENDING_EXPIRATION']);
const PERMISSION = new Set(['PENDING_EXPIRATION', 'ACCESS_NOT_GRANTED', 'CONSENT_EXPIRED', ...REVOKED]);
// The bank or Plaid is having trouble: nothing for you to do, so only a long gap is worth a notification
const theirSide = (code) => /^(INSTITUTION_|INTERNAL_SERVER_ERROR|PLANNED_MAINTENANCE|RATE_LIMIT)/.test(code || '');

const ms = (t) => (t ? new Date(t).getTime() : null);

// row: { error_code, notice_code, consent_expires_at, plaid_last_checked_at }
// Returns { kind: 'signin' | 'ending' | 'stale', ... } or null when all is well.
export function bankProblem(row, now = Date.now()) {
  const consent = ms(row.consent_expires_at), checked = ms(row.plaid_last_checked_at);
  if (row.error_code && !theirSide(row.error_code)) return { kind: 'signin', permission: PERMISSION.has(row.error_code) };
  if (REVOKED.has(row.notice_code) || (consent && consent <= now)) return { kind: 'signin', permission: true };
  if (ENDING.has(row.notice_code) || (consent && consent - now <= EXPIRING_MS)) return { kind: 'ending' };
  if (checked && now - checked > STALE_MS) return { kind: 'stale', since: checked };
  return null;
}

// list: [{ item_id, bank, problem }] for one person. Returns [{ message, items }].
// Banks that went quiet share one notification: if Plaid itself has trouble, that can be all of them.
export function bankMessages(list, tz) {
  const url = '/?tab=snapshot';
  const day = (t) => {
    const o = { weekday: 'short', month: 'short', day: 'numeric' };
    try { return new Date(t).toLocaleDateString('en-US', { ...o, timeZone: tz }); }
    catch (_) { return new Date(t).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }); }
  };
  const out = list.filter((x) => x.problem.kind !== 'stale').map((x) => ({
    items: [x],
    message: x.problem.kind === 'ending'
      ? { title: x.bank + ' will disconnect soon', body: 'Open Alenjo and tap Reconnect to keep it updating.', tag: 'bank-' + x.item_id, url }
      : { title: x.bank + (x.problem.permission ? ' needs your permission again' : ' needs you to sign in again'),
          body: 'It isn’t updating. Open Alenjo and tap Reconnect.', tag: 'bank-' + x.item_id, url },
  }));
  const stale = list.filter((x) => x.problem.kind === 'stale');
  const usual = 'This usually clears up on its own.';
  if (stale.length === 1) out.push({ items: stale, message: { title: stale[0].bank + ' isn’t updating', body: 'Last update was ' + day(stale[0].problem.since) + '. ' + usual, tag: 'bank-' + stale[0].item_id, url } });
  if (stale.length > 1) out.push({ items: stale, message: { title: stale.length + ' banks aren’t updating', body: stale.map((x) => x.bank).join(', ') + '. ' + usual, tag: 'bank-stale', url } });
  return out;
}

// What Alenjo saved can be out of date (it's only refreshed when a sync runs), so ask Plaid
// before saying anything. /item/get is free. Returns null when Plaid can't say right now.
async function freshRow(admin, row, token) {
  let d;
  try { d = await plaidRequest('/item/get', { access_token: token }); }
  catch (e) { console.error('bank check failed', e); return null; }
  if (!d.item) return null;
  const live = {
    ...row,
    error_code: d.item.error?.error_code || null,
    consent_expires_at: d.item.consent_expiration_time || null,
    plaid_last_checked_at: d.status?.transactions?.last_successful_update || row.plaid_last_checked_at,
  };
  // Keep the app in step, so "Synced" and the message on Home match the notification
  const save = {};
  if (ms(live.plaid_last_checked_at) !== ms(row.plaid_last_checked_at)) save.plaid_last_checked_at = live.plaid_last_checked_at;
  if (live.error_code && live.error_code !== row.error_code) { save.error_code = live.error_code; save.error_at = new Date().toISOString(); }
  if (Object.keys(save).length) await admin.from('plaid_items').update(save).eq('id', row.id);
  return live;
}

// Cron (hourly). dry: report what would be sent without sending or recording anything.
export async function sendBankAlerts(admin, { dry = false, now = Date.now() } = {}) {
  const { data: rows, error } = await admin.from('plaid_items')
    .select('id, user_id, institution_name_enc, error_code, notice_code, consent_expires_at, plaid_last_checked_at')
    .eq('status', 'active');
  if (error) throw new Error('banks unavailable: ' + error.message);
  const { data: sentRows, error: sentError } = await admin.from('bank_alerts_sent').select('plaid_item_id, kind');
  if (sentError) throw new Error('sent alerts unavailable: ' + sentError.message);
  const already = new Set((sentRows || []).map((r) => r.plaid_item_id + ':' + r.kind));
  const everSent = new Set((sentRows || []).map((r) => r.plaid_item_id));

  const byUser = {};
  for (const r of rows || []) (byUser[r.user_id] = byUser[r.user_id] || []).push(r);
  const report = [];
  let sent = 0;
  for (const uid of Object.keys(byUser)) {
    try {
      const healthy = [], found = [];
      let tokens = null, shown = null;
      for (const row of byUser[uid]) {
        // Anything that looks wrong here gets a fresh look before it counts
        if (!row.error_code && !bankProblem(row, now)) { healthy.push(row.id); continue; }
        if (!tokens) {
          const { data: t, error: e1 } = await admin.rpc('get_user_plaid_items', { p_user_id: uid });
          const { data: a, error: e2 } = await admin.from('accounts').select('plaid_item_id').eq('user_id', uid).eq('is_hidden', false).is('closed_at', null);
          if (e1 || e2) throw new Error((e1 || e2).message);
          tokens = Object.fromEntries((t || []).map((x) => [x.id, x.access_token]));
          shown = new Set((a || []).map((x) => x.plaid_item_id));
        }
        if (!shown.has(row.id) || !tokens[row.id]) continue;   // every account from it is hidden or closed
        const live = await freshRow(admin, row, tokens[row.id]);
        if (!live) continue;
        const problem = bankProblem(live, now);
        if (!problem) { healthy.push(row.id); continue; }
        const { data: bank } = await admin.rpc('decrypt_text', { cipher: row.institution_name_enc });
        found.push({ item_id: row.id, bank: bank || 'A bank', problem });
      }
      if (dry) {
        report.push({ user: uid.slice(0, 8), healthy: healthy.length, messages: bankMessages(found, 'America/New_York').map((m) => m.message) });
        continue;
      }
      const fixed = healthy.filter((id) => everSent.has(id));
      if (fixed.length) await admin.from('bank_alerts_sent').delete().in('plaid_item_id', fixed);

      const news = found.filter((x) => !already.has(x.item_id + ':' + x.problem.kind));
      if (!news.length) continue;
      const s = await settingsFor(admin, uid);
      if (s.banks === false || inQuietHours(s)) continue;   // after quiet hours, the next run sends it

      // Remembered first, so a failed save can't turn into the same notification every hour
      const { data: claimed, error: claimError } = await admin.from('bank_alerts_sent')
        .upsert(news.map((x) => ({ plaid_item_id: x.item_id, kind: x.problem.kind, user_id: uid })), { onConflict: 'plaid_item_id,kind', ignoreDuplicates: true })
        .select('plaid_item_id, kind');
      if (claimError) throw new Error('could not claim bank alerts: ' + claimError.message);
      const mine = new Set((claimed || []).map((c) => c.plaid_item_id + ':' + c.kind));
      const batch = bankMessages(news.filter((x) => mine.has(x.item_id + ':' + x.problem.kind)), s.tz);
      if (!batch.length) continue;
      let failed = batch.map((_, i) => i);
      try {
        const res = await sendToUser(admin, uid, batch.map((b) => b.message));
        failed = res.failed; sent += res.sent;
      } catch (e) { console.error('bank alert send failed', e); }
      // Didn't reach a device: let the next run try again
      for (const i of failed) for (const x of batch[i].items) {
        await admin.from('bank_alerts_sent').delete().eq('plaid_item_id', x.item_id).eq('kind', x.problem.kind);
      }
    } catch (e) { console.error('bank alerts failed for one person', e); }
  }
  return dry ? { dry: true, people: report } : { sent };
}
