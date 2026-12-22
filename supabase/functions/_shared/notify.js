// Turns new transactions into notifications: applies your settings, makes
// sure each transaction notifies once, holds them during quiet hours, and
// sends to every device where you allowed notifications.
import { sendPush } from './webpush.js';
import { sealerFor } from './sealer.js';

const DEFAULTS = { purchases: true, deposits: true, card_payments: true, transfers: true, bills: true, min_amount: 0, quiet: true, quiet_start: 22, quiet_end: 7, tz: 'America/New_York' };

let vapidCache = null;
export async function vapidConfig(admin) {
  if (vapidCache) return vapidCache;
  const { data, error } = await admin.rpc('get_push_config');
  if (error || !data) throw new Error('push config unavailable');
  const m = Object.fromEntries(data.map((r) => [r.name, r.secret]));
  vapidCache = { privateJwk: JSON.parse(m.vapid_private_jwk), publicKey: m.vapid_public_key, subject: 'https://alenjo.com', cronSecret: m.push_cron_secret };
  return vapidCache;
}

export async function settingsFor(admin, userId) {
  const { data } = await admin.from('notification_settings').select('*').eq('user_id', userId).maybeSingle();
  return { ...DEFAULTS, ...(data || {}) };
}

function localHour(tz) {
  try { return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date())); }
  catch (_) { return new Date().getUTCHours(); }
}
export function inQuietHours(s) {
  if (!s.quiet || s.quiet_start === s.quiet_end) return false;
  const h = localHour(s.tz);
  return s.quiet_start > s.quiet_end ? (h >= s.quiet_start || h < s.quiet_end) : (h >= s.quiet_start && h < s.quiet_end);
}

const money = (n) => '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Plaid amounts: positive = money out, negative = money in
const isDeposit = (t) => t.amount < 0;
function line(t) { return (isDeposit(t) ? '+' : '') + money(t.amount); }

// One notification per transaction up to five; a bigger batch (or the overnight summary) is grouped.
// Grouped bodies name up to six transactions so none is silently hidden.
export function buildMessages(items, overnight) {
  if (!items.length) return [];
  const url = '/?tab=transactions';
  if (items.length <= 5 && !overnight) {
    return items.map((t) => ({
      title: t.name,
      body: line(t) + ' · ' + t.account + (t.pending ? ' · Pending' : ''),
      tag: 'tx-' + t.id, url,
    }));
  }
  const buys = items.filter((t) => !isDeposit(t)), ins = items.filter(isDeposit);
  const spent = buys.reduce((s, t) => s + t.amount, 0);
  let title = buys.length && !ins.length ? buys.length + ' new purchase' + (buys.length === 1 ? '' : 's') + ' · ' + money(spent)
    : ins.length && !buys.length ? ins.length + ' new deposit' + (ins.length === 1 ? '' : 's') + ' · +' + money(ins.reduce((s, t) => s + t.amount, 0))
    : items.length + ' new transactions';
  if (overnight) title = 'Overnight · ' + title;
  const shown = items.slice(0, 6).map((t) => t.name + ' ' + line(t)).join(', ');
  return [{ title, body: shown + (items.length > 6 ? ' + ' + (items.length - 6) + ' more' : ''), tag: 'tx-group-' + Date.now(), url }];
}

// SA-011: only ever POST to real browser push services
const PUSH_HOSTS = ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'];
export function isPushService(endpoint) {
  try {
    const u = new URL(endpoint);
    const h = u.hostname.toLowerCase();
    return u.protocol === 'https:' && !u.port && (PUSH_HOSTS.includes(h) || h.endsWith('.push.apple.com') || h.endsWith('.notify.windows.com'));
  } catch (_) { return false; }
}

// One send, tried again right away if the push service hiccups
async function sendOnce(d, m, vapid) {
  for (let attempt = 0; ; attempt++) {
    let status = 0;
    try { status = await sendPush(d, m, vapid); } catch (e) { console.error('push error', e); }
    const hiccup = status === 0 || status === 429 || status >= 500;
    if (!hiccup || attempt === 1) return status;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// failed: the positions of messages that reached none of your devices, so callers can retry just those
export async function sendToUser(admin, userId, messages, onlyEndpoint) {
  if (!messages.length) return { sent: 0, devices: 0, failed: [] };
  const vapid = await vapidConfig(admin);
  let q = admin.from('push_devices').select('id, endpoint, p256dh, auth').eq('user_id', userId);
  if (onlyEndpoint) q = q.eq('endpoint', onlyEndpoint);
  const { data: devices, error } = await q;
  if (error) throw new Error('devices unavailable: ' + error.message);   // not the same as having no devices
  let sent = 0;
  const reached = new Set();
  for (const d of devices || []) {
    if (!isPushService(d.endpoint)) { console.error('skipped non-push endpoint'); continue; }
    for (let i = 0; i < messages.length; i++) {
      const status = await sendOnce(d, messages[i], vapid);
      if (status === 404 || status === 410) { console.log('push device gone', status); await admin.from('push_devices').delete().eq('id', d.id); break; }
      if (status >= 200 && status < 300) { sent++; reached.add(i); await admin.from('push_devices').update({ last_success_at: new Date().toISOString() }).eq('id', d.id); }
      else console.error('push failed', status);
    }
  }
  return { sent, devices: (devices || []).length, failed: messages.map((_, i) => i).filter((i) => !reached.has(i)) };
}

// The items behind the messages that didn't arrive (a grouped message stands for all of them)
function unsent(items, messages, res) {
  if (!res.devices) return [];
  return messages.length === items.length ? res.failed.map((i) => items[i]) : res.failed.length ? items : [];
}

// Your switches in Settings: card payments and moves between your own accounts have their own
function wanted(t, s) {
  if (t.kind === 'card_payment') return s.card_payments !== false;
  if (t.kind === 'transfer') return s.transfers !== false;
  return isDeposit(t) ? s.deposits : s.purchases;
}

// items: [{ id, pending_id, name, amount, account, pending, kind }]
export async function deliver(admin, userId, items) {
  if (!items.length) return { sent: 0 };
  // Settings first: only what is really announced is remembered as announced. A $1 gas hold under
  // your minimum must not silence the full amount when it posts.
  const s = await settingsFor(admin, userId);
  const want = items.filter((t) => wanted(t, s) && Math.abs(t.amount) >= Number(s.min_amount || 0));
  if (!want.length) return { sent: 0, off: items.length };
  // A posted transaction whose pending version already notified stays quiet
  const pendIds = want.map((t) => t.pending_id).filter(Boolean);
  let seenPending = new Set();
  if (pendIds.length) {
    const { data } = await admin.from('notified_transactions').select('transaction_id').in('transaction_id', pendIds);
    seenPending = new Set((data || []).map((r) => r.transaction_id));
  }
  // Claim each id once; if another sync already claimed it, skip it
  const claim = () => admin.from('notified_transactions')
    .upsert(want.map((t) => ({ transaction_id: t.id, user_id: userId })), { onConflict: 'transaction_id', ignoreDuplicates: true })
    .select('transaction_id');
  let { data: claimed, error } = await claim();
  if (error) ({ data: claimed, error } = await claim());
  if (error) throw new Error('could not claim notifications: ' + error.message);
  const fresh = new Set((claimed || []).map((r) => r.transaction_id));
  const due = want.filter((t) => fresh.has(t.id) && !(t.pending_id && seenPending.has(t.pending_id)));
  if (!due.length) return { sent: 0, already: want.length };
  const hold = async (list, extra) => {
    const sealer = await sealerFor(userId);
    const rows = await Promise.all(list.map(async (t) => {
      const item = { ...t, ...extra };
      return { user_id: userId, item: sealer.on ? { sealed: await sealer.sealValue('push_queue', item) } : item };
    }));
    const { error: e } = await admin.from('push_queue').insert(rows);
    if (e) console.error('could not hold notifications', e.message);
  };
  if (inQuietHours(s)) { await hold(due, {}); return { queued: due.length }; }
  // Anything that didn't reach your phone is held so the next flush tries again
  const messages = buildMessages(due, false);
  let res;
  try { res = await sendToUser(admin, userId, messages); }
  catch (e) { console.error('send failed', e); await hold(due, { retry: true }); return { sent: 0, retrying: due.length }; }
  const left = unsent(due, messages, res);
  if (left.length) await hold(left, { retry: true });
  return { sent: res.sent, devices: res.devices, ...(left.length ? { retrying: left.length } : {}) };
}

// Morning: send what was held overnight as one summary
export async function flushQueues(admin) {
  const { data: rows } = await admin.from('push_queue').select('id, user_id, item, created_at').order('created_at');
  const byUser = {};
  for (const r of rows || []) (byUser[r.user_id] = byUser[r.user_id] || []).push(r);
  let users = 0;
  for (const uid of Object.keys(byUser)) {
    const s = await settingsFor(admin, uid);
    if (inQuietHours(s)) continue;
    const list = byUser[uid];
    try {
      const sealer = await sealerFor(uid);
      for (const r of list) if (r.item.sealed) r.item = await sealer.openValue('push_queue', r.item.sealed);
    } catch (e) { console.error('flush: could not unlock', e.message); continue; }
    // Held overnight -> one summary. Only retries of a failed send -> sent as they were.
    const overnight = list.some((r) => !r.item.retry);
    // Cleared once it reaches your phone (or there's no phone to send to). If the push service
    // failed, they stay and the next run (15 min) tries again, for up to a day.
    const items = list.map((r) => r.item), messages = buildMessages(items, overnight);
    let left = items;
    try { left = unsent(items, messages, await sendToUser(admin, uid, messages)); }
    catch (e) { console.error('flush failed', e); }
    const dayAgo = Date.now() - 86400000;
    const done = list.filter((r) => !left.includes(r.item) || new Date(r.created_at).getTime() < dayAgo);
    if (done.length) await admin.from('push_queue').delete().in('id', done.map((r) => r.id));
    users++;
  }
  return { users };
}
