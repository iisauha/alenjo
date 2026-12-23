-- "Divvy it up": what makes up a month's budget (Netflix, Spotify... inside Subscriptions), each with
-- an amount and how often it's due, so planned bills can show in Coming up on Home.
-- Kept on the budget's own row, so it's covered by the same access rules and goes when the budget goes.
-- Additive only: versions of the app that don't know the column leave it alone.
-- Each item: { id, name, amount, every: 'month' | days, start: 'YYYY-MM-DD' | null, show, added, paid: [dates], stopped? }
alter table public.category_budgets add column if not exists items jsonb not null default '[]'::jsonb;

alter table public.category_budgets drop constraint if exists category_budgets_items_check;
alter table public.category_budgets add constraint category_budgets_items_check
  check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100 and length(items::text) <= 100000);
