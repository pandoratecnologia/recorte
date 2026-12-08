-- Recorte: esquema do Supabase.
-- Rode no SQL Editor do seu projeto (Dashboard → SQL Editor → New query → Run).

create table if not exists public.items (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('clip', 'folder', 'tag')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  server_at timestamptz not null default clock_timestamp()
);

create index if not exists items_user_server_at on public.items (user_id, server_at);

-- server_at marca quando o servidor recebeu a versão; os aparelhos baixam o que mudou depois do último pull.
create or replace function public.items_touch() returns trigger
language plpgsql as $$
begin
  new.server_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
for each row execute function public.items_touch();

alter table public.items enable row level security;

drop policy if exists "items: dono lê" on public.items;
create policy "items: dono lê" on public.items for select using (auth.uid() = user_id);
drop policy if exists "items: dono insere" on public.items;
create policy "items: dono insere" on public.items for insert with check (auth.uid() = user_id);
drop policy if exists "items: dono altera" on public.items;
create policy "items: dono altera" on public.items for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "items: dono apaga" on public.items;
create policy "items: dono apaga" on public.items for delete using (auth.uid() = user_id);

-- Tempo real: avisa os outros aparelhos na hora.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'items'
  ) then
    alter publication supabase_realtime add table public.items;
  end if;
end $$;

-- Anexos (imagens, PDFs, arquivos): bucket privado, uma pasta por usuário.
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "anexos: dono lê" on storage.objects;
create policy "anexos: dono lê" on storage.objects for select
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "anexos: dono envia" on storage.objects;
create policy "anexos: dono envia" on storage.objects for insert
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "anexos: dono altera" on storage.objects;
create policy "anexos: dono altera" on storage.objects for update
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "anexos: dono apaga" on storage.objects;
create policy "anexos: dono apaga" on storage.objects for delete
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
