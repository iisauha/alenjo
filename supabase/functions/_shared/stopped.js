// A notification when one card or account stops updating while its bank keeps going. When a bank
// replaces or closes a card, Plaid just stops sending it: no error, so its purchases go missing
// quietly. The rule (a week behind) is stopped_accounts() in the database; the app shows the same
// on Home. Each account notifies once, and again only if it came back in between.
import { settingsFor, inQuietHours, sendToUser } from './notify.js';
import { plaidRequest } from './plaid.js';

// row: { account_id, type, label, bank, since }
export function stoppedMessage(row, tz) {
  const o = { weekday: 'short', month: 'short', day: 'numeric' };
  let day;
  try { day = new Date(row.since).toLocaleDateString('en-US', { ...o, timeZone: tz }); }
  catch (_) { day = new Date(row.since).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }); }
  const card = row.type === 'credit';
  const name = (row.label || '').replace(/\s*[*•]+\s*\d{2,4}\s*$/, '') || (card ? 'A card' : 'An account');
  return {
    title: name + ' stopped updating',
    body: 'Nothing from ' + (row.bank || 'your bank') + ' since ' + day + '. If the ' + (card ? 'card' : 'account') + ' was replaced, open Alenjo to add the new one.',
    tag: 'stopped-' + row.account_id, url: '/?tab=snapshot',
  };
}

// Ask Plaid before saying anything: true only when the bank answers and this account isn't in it
async function reallyGone(row, token) {
  try {
    const d = await plaidRequest('/accounts/get', { access_token: token });
    return !d.error_code && Array.isArray(d.accounts) && !d.accounts.some((a) => a.account_id === row.plaid_account_id);
  } catch (e) { console.error('stopped account check failed', e); return false; }
}

// Cron (hourly, with the bank alerts). dry: report what would be sent without sending or recording.
export async function sendStoppedAlerts(admin, { dry = false } = {}) {
  const { data: rows, error } = await admin.rpc('stopped_accounts');
  if (error) throw new Error('stopped accounts unavailable: ' + error.message);
  const { data: sentRows, error: sentError } = await admin.from('stopped_alerts_sent').select('account_id, since');
  if (sentError) throw new Error('sent alerts unavailable: ' + sentError.message);
  // Remembered with the time it last updated, so an account that came back and stopped again is new
  const already = new Map((sentRows || []).map((r) => [r.account_id, new Date(r.since).getTime()]));

  const byUser = {};
  for (const r of rows || []) {
    if (already.get(r.account_id) === new Date(r.since).getTime()) continue;
    (byUser[r.user_id] = byUser[r.user_id] || []).push(r);
  }
  const report = [];
  let sent = 0;
  for (const uid of Object.keys(byUser)) {
    try {
      const s = await settingsFor(admin, uid);
      if (!dry && (s.banks === false || inQuietHours(s))) continue;   // after quiet hours, the next run sends it
      const { data: t, error: e1 } = await admin.rpc('get_user_plaid_items', { p_user_id: uid });
      if (e1) throw new Error(e1.message);
      const tokens = Object.fromEntries((t || []).map((x) => [x.id, x.access_token]));
      const gone = [];
      for (const r of byUser[uid]) if (tokens[r.plaid_item_id] && await reallyGone(r, tokens[r.plaid_item_id])) gone.push(r);
      if (dry) { report.push({ user: uid.slice(0, 8), messages: gone.map((r) => stoppedMessage(r, s.tz)) }); continue; }
      if (!gone.length) continue;

      // Remembered first, so a failed save can't turn into the same notification every hour
      const { error: claimError } = await admin.from('stopped_alerts_sent')
        .upsert(gone.map((r) => ({ account_id: r.account_id, user_id: uid, since: r.since, sent_at: new Date().toISOString() })), { onConflict: 'account_id' });
      if (claimError) throw new Error('could not claim stopped alerts: ' + claimError.message);
      let failed = gone.map((_, i) => i);
      try {
        const res = await sendToUser(admin, uid, gone.map((r) => stoppedMessage(r, s.tz)));
        failed = res.failed; sent += res.sent;
      } catch (e) { console.error('stopped alert send failed', e); }
      // Didn't reach a device: let the next run try again
      for (const i of failed) await admin.from('stopped_alerts_sent').delete().eq('account_id', gone[i].account_id);
    } catch (e) { console.error('stopped alerts failed for one person', e); }
  }
  return dry ? { dry: true, people: report } : { sent };
}
