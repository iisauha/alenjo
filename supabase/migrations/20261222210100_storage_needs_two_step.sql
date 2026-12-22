-- Your photo, card art and logos were limited to your own files, but a session that had only your
-- password (no two-step code yet) could reach them. Now they need the code too, like every table.
create policy mfa_required on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('avatars', 'card-designs', 'logos') or (select public.mfa_satisfied()))
  with check (bucket_id not in ('avatars', 'card-designs', 'logos') or (select public.mfa_satisfied()));
