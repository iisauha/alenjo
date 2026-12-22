import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { keyFor } from "./sealer.js";

// Gives a signed-in person their own encryption key, so their app can lock and unlock their data.
// Never anyone else's: the key is made from the user id in the checked sign-in.
const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://alenjo.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);
    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error } = await userClient.auth.getUser();
    if (error || !user) return json({ error: 'Unauthorized' }, 401);
    // Two-step sign-in must be completed first (server-side check)
    const { data: mfaOk } = await userClient.rpc('mfa_satisfied');
    if (mfaOk !== true) return json({ error: 'Two-step sign-in required' }, 403);
    const k = await keyFor(user.id);
    if (k.key) {
      // Keeps a record of every time a key is given out, for 90 days
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const { error: logError } = await admin.from('key_log').insert({ user_id: user.id, what: 'app' });
      if (logError) throw new Error('key log: ' + logError.message);
      await admin.from('key_log').delete().eq('user_id', user.id).lt('at', new Date(Date.now() - 90 * 86400000).toISOString());
    }
    return json(k);
  } catch (e) {
    console.error('data-key error', (e as Error)?.message);
    return json({ error: 'Internal server error' }, 500);
  }
});
