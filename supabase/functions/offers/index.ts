import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Card offers for the Benefits tab, from offer.love. The app sends the banks of your cards
// (Chase, Amex...); this returns each bank's current offers. The offer.love key lives in Supabase
// Vault (`offerlove_api_key`), readable only with the service role through get_offerlove_key(),
// and is sent to offer.love in a header, never in a URL. Its free tier allows 100 calls a day for
// everyone together, so each bank's offers are kept in offer_cache for 6 hours and shared by every
// person with a card from that bank. Nothing about you is sent to offer.love: only the bank's name.
const FRESH_MS = 6 * 60 * 60 * 1000;
// The banks offer.love has offers for, by the name its API expects
const BANKS = ['Chase', 'Amex', 'Citi', 'BoA', 'Wells Fargo', 'US Bank', 'Paypal'];

const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://alenjo.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

// Only the fields the app shows, checked and trimmed (this is outside data)
function clean(o: any, bank: string) {
  const id = str(o && o.offerId, 80);
  const merchant = str(o && o.merchantName, 80);
  const title = str(o && o.title, 200);
  if (!id || !merchant || !title) return null;
  const slug = str(o.domainSld, 60).toLowerCase();
  return {
    id, bank, merchant, title,
    slug: /^[a-z0-9-]+$/.test(slug) ? slug : '',
    details: str(o.details, 1500),
    added: day(o.addedAt),
    expires: day(o.expiresAt),
  };
}

function claims(token: string): any {
  try {
    const p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(p + '='.repeat((4 - p.length % 4) % 4)));
  } catch { return {}; }
}

let keyCache = '';
async function offerloveKey(admin: any) {
  if (keyCache) return keyCache;
  const { data, error } = await admin.rpc('get_offerlove_key');
  if (error || typeof data !== 'string' || !data) throw new Error('offer.love key unavailable');
  keyCache = data;
  return keyCache;
}

async function fetchBank(bank: string, key: string) {
  const url = `https://data.offer.love/v1/banks/${encodeURIComponent(bank)}`;
  const res = await fetch(url, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`offer.love ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data && data.results) ? data.results : [];
  return list.map((o: any) => clean(o, bank)).filter(Boolean);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    // Signed in, and past two-step sign-in if it's on (the same rule the database applies)
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Unauthorized' }, 401);
    const { data: u } = await admin.auth.getUser(token);
    const user = u?.user;
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (claims(token).aal !== 'aal2') {
      const { data: fl } = await admin.auth.admin.mfa.listFactors({ userId: user.id });
      if ((fl?.factors || []).some((f: any) => f.status === 'verified')) return json({ error: 'Enter your two-step code first' }, 403);
    }

    const asked = (new URL(req.url).searchParams.get('banks') || '').split(',').map((b) => b.trim());
    const banks = BANKS.filter((b) => asked.includes(b));
    if (!banks.length) return json({ offers: [], unavailable: [] });

    const { data: cached } = await admin.from('offer_cache').select('bank, offers, fetched_at').in('bank', banks);
    const byBank: Record<string, any> = {};
    (cached || []).forEach((r: any) => { byBank[r.bank] = r; });

    const today = new Date().toISOString().slice(0, 10);
    const offers: any[] = [];
    const unavailable: string[] = [];
    await Promise.all(banks.map(async (bank) => {
      const row = byBank[bank];
      let list = row ? row.offers : null;
      const stale = !row || Date.now() - new Date(row.fetched_at).getTime() > FRESH_MS;
      if (stale) {
        try {
          list = await fetchBank(bank, await offerloveKey(admin));
          await admin.from('offer_cache').upsert({ bank, offers: list, fetched_at: new Date().toISOString() });
        } catch (e) {
          // Keep showing the last offers we had (still filtered by their end date below)
          console.error('offers', bank, String(e));
        }
      }
      if (!Array.isArray(list)) { unavailable.push(bank); return; }
      list.forEach((o: any) => { if (!o.expires || o.expires >= today) offers.push(o); });
    }));

    return json({ offers, unavailable });
  } catch (e) {
    console.error('offers', String(e));
    return json({ error: 'Could not load offers' }, 500);
  }
});
