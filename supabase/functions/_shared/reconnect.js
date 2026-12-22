// Re-added a bank whose history you kept: folds the old history into the new connection.
// Duplicates are dropped (your edits move over), anything the new import missed is kept.
// The matching needs amounts, dates and names, which can be encrypted, so it happens here;
// the database then applies the whole result at once (apply_reconnect).
import { allRows } from './sealer.js';

const EDITS = globalThis.AlenjoSeal.FIELDS.transaction_actions;
const DAY = 86400000;
const isManual = (id) => id.startsWith('manual_');
const dayOf = (t) => Date.parse((t.authorized_date || t.date) + 'T00:00:00Z');
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// oldTx, newTx: opened rows. edits: Map of transaction id -> opened transaction_actions row.
export function planMerge(oldTx, newTx, edits) {
  const plan = { moves: [], sets: [], drop_actions: [], drop_tx: [], keep_tx: [] };
  const used = new Set(), has = new Map(edits);
  const candidates = newTx.filter((t) => !isManual(t.id));
  const find = (tx, nameFirst) => {
    const gap = (t) => Math.abs(dayOf(t) - dayOf(tx)) / DAY, other = (t) => (t.name === tx.name ? 0 : 1);
    return candidates
      .filter((t) => !used.has(t.id) && Number(t.amount) === Number(tx.amount) && gap(t) <= 3)
      .sort((a, b) => (nameFirst ? other(a) - other(b) || gap(a) - gap(b) : gap(a) - gap(b) || other(a) - other(b)) || byId(a, b))[0] || null;
  };
  const move = (from, to) => { plan.moves.push({ from, to }); has.set(to, has.get(from)); has.delete(from); };
  const drop = (id) => { if (has.has(id)) { plan.drop_actions.push(id); has.delete(id); } };

  for (const tx of [...oldTx].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : byId(a, b)))) {
    // An old pending charge: if the new connection has it (still pending or posted), your edits
    // move to that copy; then the old one goes. Unmatched, it was stale (posted or dropped).
    const m = isManual(tx.id) && !tx.pending ? null : find(tx, tx.pending);
    if (m) used.add(m.id);
    if (!m && !tx.pending) { plan.keep_tx.push(tx.id); continue; }
    const mine = has.get(tx.id);
    if (m && mine) {
      const theirs = has.get(m.id);
      if (!theirs) move(tx.id, m.id);
      else if (!tx.pending) {
        // Both copies have edits: keep the new copy's, fill anything it's missing from the old one
        const merged = { ...theirs };
        for (const f of EDITS) merged[f] = theirs[f] ?? mine[f] ?? null;
        has.set(m.id, merged);
        plan.sets = plan.sets.filter((s) => s.transaction_id !== m.id).concat(merged);
      }
    }
    drop(tx.id);
    plan.drop_tx.push(tx.id);
  }
  return plan;
}

export async function mergeReconnected(admin, sealer, userId, itemId) {
  const { data: pairs, error } = await admin.rpc('reconnect_pairs', { p_user_id: userId, p_item_id: itemId });
  if (error) throw new Error(error.message);
  const total = { accounts: 0, duplicates_dropped: 0, kept_from_old: 0 };
  for (const pair of pairs || []) {
    const load = async (pid) => sealer.openAll('synced_transactions', await allRows(() =>
      admin.from('synced_transactions').select('*').eq('user_id', userId).eq('plaid_account_id', pid).order('id')));
    const [oldTx, newTx] = [await load(pair.old_pid), await load(pair.new_pid)];
    const ids = new Set([...oldTx, ...newTx].map((t) => t.id));
    const rows = (await allRows(() => admin.from('transaction_actions').select('*').eq('user_id', userId).order('id')))
      .filter((a) => ids.has(a.transaction_id));
    const edits = new Map((await sealer.openAll('transaction_actions', rows)).map((a) => [a.transaction_id, a]));
    const plan = planMerge(oldTx, newTx, edits);
    plan.sets = await sealer.sealAll('transaction_actions', plan.sets);
    const { error: applyError } = await admin.rpc('apply_reconnect', { p_user_id: userId, p_item_id: itemId, p_old_id: pair.old_id, p_new_id: pair.new_id, p_plan: plan });
    if (applyError) throw new Error(applyError.message);
    total.accounts++;
    total.duplicates_dropped += plan.drop_tx.length;
    total.kept_from_old += plan.keep_tx.length;
  }
  return total;
}
