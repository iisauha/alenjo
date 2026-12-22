// The encryption key, server side. DATA_KEY (32+ random bytes, base64) is a function secret, so it
// can't be reached with a database query. Without it nothing is encrypted and all works as before.
// DATA_ONLY says whose data is saved with no readable copy: empty for nobody, 'all', or user ids
// separated by commas (to try it on one account first).
import './seal.js';

const env = (k) => (typeof Deno !== 'undefined' ? Deno.env.get(k) : process.env[k]);

export function sealedOnly(userId) {
  const v = String(env('DATA_ONLY') || '').split(',').map((s) => s.trim()).filter(Boolean);
  return v.includes('all') || v.includes(userId);
}
// { key, only } for the person's own app. key is null while encryption is off.
export async function keyFor(userId) {
  const master = env('DATA_KEY');
  if (!master) return { key: null, only: false };
  return { key: await globalThis.AlenjoSeal.userKey(master, userId), only: sealedOnly(userId) };
}
export async function sealerFor(userId) {
  const k = await keyFor(userId);
  return globalThis.AlenjoSeal.create(userId, k.key, k.only);
}

// Supabase gives at most 1000 rows at a time: page through so nothing is cut off
export async function allRows(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}
