import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { sealData, ACTIONS } from "./sealdata.js";
import { vapidConfig } from "./notify.js";

// Owner only (x-cron-secret, from Vault): { action, user_id }. See sealdata.js for the actions.
// Answers with row counts per table, never with anything from a row.
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const cfg = await vapidConfig(admin);
    if (!same(req.headers.get('x-cron-secret') || '', cfg.cronSecret)) return json({ error: 'Unauthorized' }, 401);
    const body = await req.json().catch(() => ({}));
    if (!ACTIONS.includes(body.action)) return json({ error: 'action must be one of ' + ACTIONS.join(', ') }, 400);
    if (!/^[0-9a-f-]{36}$/i.test(String(body.user_id || ''))) return json({ error: 'user_id is required' }, 400);
    if (body.action !== 'status') {
      const { error } = await admin.from('key_log').insert({ user_id: body.user_id, what: 'seal-data ' + body.action });
      if (error) throw new Error('key log: ' + error.message);
    }
    return json(await sealData(admin, body.action, body.user_id));
  } catch (e) {
    console.error('seal-data error', (e as Error)?.message);
    return json({ error: (e as Error)?.message || 'Internal error' }, 500);
  }
});
