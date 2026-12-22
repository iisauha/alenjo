// Moves people's saved rows between readable and encrypted (see README, Encrypted data).
// Reports counts only, never what is in a row.
//   status   how many rows are readable, encrypted, or both
//   fill     add the encrypted copy beside each readable row
//   check    unlock every encrypted copy and compare it with the readable one
//   erase    empty the readable columns, only of rows whose encrypted copy matches exactly
//   restore  the way back: fill the readable columns from the encrypted copy
import { sealerFor, sealedOnly, allRows } from './sealer.js';

const { FIELDS, KEYED, readable } = globalThis.AlenjoSeal;
const ORDER = { category_budgets: ['month', 'direction', 'category'], user_category_map: ['source'] };
export const ACTIONS = ['status', 'fill', 'check', 'erase', 'restore'];

// The same value can be written two ways (12.50 and 12.5, or a time with Z and with +00:00)
const TIMES = new Set(['authorized_datetime']);
const NUMBERS = /^(amount.*|split_.*|apr_.*|.*_(amount|balance|rate|principal|interest|paid|payment|lat|lon|price|value|basis)|quantity|interest_rate)$/;
function norm(f, v) {
  if (v === null || v === undefined) return null;
  if (TIMES.has(f)) return Date.parse(v);
  if (NUMBERS.test(f) && v !== '' && !isNaN(Number(v))) return Number(v);
  if (typeof v === 'object') return sorted(v);
  return v;
}
function sorted(v) {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
  return v;
}
function matches(table, row, body) {
  const cols = KEYED[table] ? FIELDS[table].concat(KEYED[table]) : FIELDS[table];
  return cols.every((f) => JSON.stringify(norm(f, row[f])) === JSON.stringify(norm(f, body[f])));
}

export async function sealData(admin, action, userId) {
  const s = await sealerFor(userId);
  if (action !== 'status' && !s.on) throw new Error('DATA_KEY is not set');
  if (action === 'erase' && !sealedOnly(userId)) throw new Error('Add this user to DATA_ONLY first, or new rows would be saved readable again');
  if (action === 'restore' && sealedOnly(userId)) throw new Error('Take this user out of DATA_ONLY first');
  const report = {};
  for (const table of Object.keys(FIELDS)) {
    const k = KEYED[table];
    const rows = await allRows(() => (ORDER[table] || ['id']).reduce((q, c) => q.order(c), admin.from(table).select('*').eq('user_id', userId)));
    const r = report[table] = { rows: rows.length, readable: 0, encrypted: 0, matching: 0, problems: 0, changed: 0, skipped: 0 };
    const changes = [];
    // A budget or category saved both ways: the newest counts, the other one goes
    const twin = new Map();
    if (k && (action === 'erase' || action === 'restore')) {
      for (const row of rows) {
        const id = [row.account_id, row.month, row.direction, readable(table, row) ? await s.label(row[k]) : row[k]].join('|');
        twin.set(id, (twin.get(id) || []).concat(row));
      }
    }
    const loser = new Set();
    for (const pair of twin.values()) {
      if (pair.length < 2) continue;
      pair.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
      pair.slice(1).forEach((x) => loser.add(x));
    }
    for (const row of rows) {
      const plain = readable(table, row);
      if (plain) r.readable++;
      if (row.sealed) r.encrypted++;
      if (action === 'status') continue;
      if (loser.has(row)) { changes.unshift({ was: row, del: true }); continue; }
      let body = null;
      if (row.sealed) { try { body = await s.openValue(table, row.sealed); } catch (_) { /* counted below */ } }
      if (!plain) {
        if (!body) r.problems++;   // encrypted and can't be opened, or empty
        else if (action === 'restore') changes.push({ was: row, set: body });
        else r.matching++;
        continue;
      }
      const same = !!body && matches(table, row, body);
      if (same) r.matching++;
      if (action === 'check' && !same) r.problems++;
      if (action === 'fill' && !same) {
        // Always add the copy only, even for someone in DATA_ONLY: erasing is its own step
        const values = Object.fromEntries(FIELDS[table].concat(k || []).map((f) => [f, row[f]]));
        changes.push({ was: row, set: { sealed: await s.sealValue(table, values) } });
      }
      if (action === 'erase') {
        if (!same) { r.problems++; continue; }
        const set = Object.fromEntries(FIELDS[table].map((f) => [f, null]));
        if (k) set[k] = await s.label(row[k]);
        changes.push({ was: row, set });
      }
    }
    // Each change applies only if the row is still exactly as it was read
    for (let i = 0; i < changes.length; i += 200) {
      const part = changes.slice(i, i + 200);
      const { data, error } = await admin.rpc('seal_apply', { p_user_id: userId, p_table: table, p_changes: part });
      if (error) throw new Error(table + ': ' + error.message);
      r.changed += data; r.skipped += part.length - data;
    }
  }
  return report;
}
