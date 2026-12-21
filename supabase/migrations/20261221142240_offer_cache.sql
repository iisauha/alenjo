-- Benefits tab: card offers from offer.love, one row per bank (Chase, Amex...). The `offers`
-- server function fills it and reads it with the service role; offer.love's free tier allows
-- 100 calls a day in all, so each bank is fetched at most every 6 hours and shared by everyone
-- with a card from that bank. Nothing personal is kept here, only the banks' public offers.
create table if not exists public.offer_cache (
  bank text primary key check (bank in ('Chase', 'Amex', 'Citi', 'BoA', 'Wells Fargo', 'US Bank', 'Paypal')),
  offers jsonb not null default '[]'::jsonb check (jsonb_typeof(offers) = 'array'),
  fetched_at timestamptz not null default now()
);
alter table public.offer_cache enable row level security;
-- No policies: only the server function (service role) reads or writes it
revoke all on public.offer_cache from anon, authenticated;

-- The offer.love API key is kept in Supabase Vault as `offerlove_api_key` (put there by hand,
-- never in this repo). Only the service role, which the `offers` function uses, can read it.
create or replace function public.get_offerlove_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'offerlove_api_key' limit 1;
$$;
revoke all on function public.get_offerlove_key() from public, anon, authenticated;
grant execute on function public.get_offerlove_key() to service_role;
