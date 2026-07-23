-- Verdant schema for Supabase.
-- Run this once in the Supabase SQL editor (Dashboard -> SQL Editor -> New query).

create extension if not exists "uuid-ossp";

-- Generic document tables: the app stores full documents as jsonb and syncs
-- last-write-wins by updated_at. One table per logical collection.

do $$
declare
  t text;
begin
  foreach t in array array[
    'plants','species_profiles','schedules','events','props',
    'reminders','locations','photos','push_subs'
  ]
  loop
    execute format($f$
      create table if not exists %I (
        id uuid primary key,
        owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
        data jsonb not null,
        updated_at timestamptz not null default now(),
        deleted boolean not null default false
      );
    $f$, t);
    execute format('alter table %I enable row level security;', t);
    execute format($f$
      drop policy if exists "owner_all" on %I;
      create policy "owner_all" on %I
        for all
        using (owner = auth.uid())
        with check (owner = auth.uid());
    $f$, t, t);
    execute format('create index if not exists %I on %I (owner, updated_at);', t || '_owner_updated_idx', t);
  end loop;
end $$;

-- Photo storage bucket (private; each user reads/writes only their own folder).
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "photos_owner_select" on storage.objects;
create policy "photos_owner_select" on storage.objects
  for select using (
    bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "photos_owner_insert" on storage.objects;
create policy "photos_owner_insert" on storage.objects
  for insert with check (
    bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "photos_owner_update" on storage.objects;
create policy "photos_owner_update" on storage.objects
  for update using (
    bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "photos_owner_delete" on storage.objects;
create policy "photos_owner_delete" on storage.objects
  for delete using (
    bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Recommended: in Authentication -> Settings, disable public signups after
-- you create your own account, since this is a single-user app.
