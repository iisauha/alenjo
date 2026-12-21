-- The Benefits tab was removed (#111). Its cache of offer.love offers and the reader for the
-- offer.love key go with it; the key itself is deleted from Vault.
drop function if exists public.get_offerlove_key();
drop table if exists public.offer_cache;
delete from vault.secrets where name = 'offerlove_api_key';
