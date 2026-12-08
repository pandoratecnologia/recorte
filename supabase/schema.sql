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

-- Atalho do iPhone: salvar pela folha de Compartilhar sem abrir o app.
-- Cada usuário gera uma chave em Ajustes; aqui fica só o hash SHA-256 dela.
create table if not exists public.capture_keys (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

alter table public.capture_keys enable row level security;

drop policy if exists "chave: dono lê" on public.capture_keys;
create policy "chave: dono lê" on public.capture_keys for select using (auth.uid() = user_id);
drop policy if exists "chave: dono cria" on public.capture_keys;
create policy "chave: dono cria" on public.capture_keys for insert with check (auth.uid() = user_id);
drop policy if exists "chave: dono troca" on public.capture_keys;
create policy "chave: dono troca" on public.capture_keys for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "chave: dono apaga" on public.capture_keys;
create policy "chave: dono apaga" on public.capture_keys for delete using (auth.uid() = user_id);

-- Mesma regra do normalizeUrl do app: sem esquema, www, #, parâmetros de rastreio e barra final.
create or replace function public.recorte_norm_url(u text)
returns text
language sql
immutable
set search_path = ''
as $$
  with parts as (
    select regexp_replace(regexp_replace(split_part(btrim(u), '#', 1), '^https?://', '', 'i'), '^www\.', '', 'i') as x
  ), split as (
    select split_part(x, '?', 1) as base,
           case when position('?' in x) > 0 then substr(x, position('?' in x) + 1) else '' end as q
    from parts
  ), kept as (
    select string_agg(p, '&' order by n) as q
    from split, regexp_split_to_table(split.q, '&') with ordinality as t(p, n)
    where p <> '' and split_part(p, '=', 1) !~ '^(utm_|fbclid|gclid|igshid|si$|ref$|ref_src)'
  )
  select lower(regexp_replace(split.base, '/$', '') || coalesce('?' || nullif(kept.q, ''), ''))
  from split, kept
$$;

-- Só para o /api/save conferir a chave antes de buscar a prévia do link.
create or replace function public.check_capture_key(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_key is not null and length(p_key) between 32 and 200 and exists (
    select 1 from public.capture_keys k where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
  )
$$;

-- Grava um clipe na biblioteca do dono da chave. Chamada pelo /api/save.
-- O clipe é remontado aqui com uma lista fixa de campos e tipos conferidos,
-- então quem chamar direto pela API não consegue gravar nada fora do formato.
create or replace function public.save_clip_with_key(p_key text, p_clip jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_id uuid;
  v_now timestamptz := clock_timestamp();
  v_stamp text;
  v_url text;
  v_note text;
  v_title text;
  v_type text;
  v_fields jsonb;
  v_existing record;
begin
  if p_key is null or length(p_key) < 32 or length(p_key) > 200 then
    raise exception 'Chave do atalho inválida' using errcode = '28000';
  end if;

  select k.user_id into v_user
  from public.capture_keys k
  where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');

  if v_user is null then
    raise exception 'Chave do atalho inválida' using errcode = '28000';
  end if;

  if p_clip is null or jsonb_typeof(p_clip) <> 'object' or pg_column_size(p_clip) > 262144 then
    raise exception 'Clipe inválido' using errcode = '22023';
  end if;

  -- Um envio por vez por usuário: o limite e o teste de duplicado não sofrem corrida.
  perform pg_advisory_xact_lock(hashtextextended('recorte-atalho:' || v_user::text, 0));
  v_stamp := to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

  if (select count(*) from public.items i
      where i.user_id = v_user
        and i.server_at > v_now - interval '1 minute'
        and i.data->>'device' = 'Atalho do iPhone'
        and i.data->>'createdAt' > to_char((v_now - interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) >= 30 then
    raise exception 'Muitos envios seguidos. Tente de novo em um minuto.' using errcode = '54000';
  end if;

  v_url := nullif(left(btrim(coalesce(p_clip->>'url', '')), 2048), '');
  if v_url is not null and v_url !~* '^https?://[^\s]+$' then
    raise exception 'Só links http ou https' using errcode = '22023';
  end if;

  if v_url is not null then
    select i.id into v_existing
    from public.items i
    where i.user_id = v_user and i.kind = 'clip' and not i.deleted
      and i.data->>'trashedAt' is null
      and i.data->>'url' is not null
      and public.recorte_norm_url(i.data->>'url') = public.recorte_norm_url(v_url)
    limit 1;
    if found then
      -- Não devolve nada do que está guardado: a chave só grava, não lê a biblioteca.
      return jsonb_build_object('duplicate', true, 'title', left(coalesce(nullif(btrim(p_clip->>'title'), ''), v_url), 300));
    end if;
  end if;

  v_note := left(coalesce(p_clip->>'note', ''), 20000);
  v_title := left(coalesce(nullif(btrim(p_clip->>'title'), ''), v_url, nullif(left(btrim(v_note), 80), ''), 'Nota'), 300);
  v_type := coalesce(p_clip->>'type', '');
  if v_type not in ('article','video','recipe','shopping','podcast','music','movie','tv','book','app','paper','job','home','car','restaurant',
                    'travel','game','course','event','social','discussion','place','repo','code','pdf','document','image','file','note','quote','website') then
    v_type := case when v_url is null then 'note' else 'website' end;
  end if;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'label', left(e->>'label', 80),
           'value', left(e->>'value', 300),
           'icon', case when jsonb_typeof(e->'icon') = 'string' and e->>'icon' ~ '^[A-Za-z0-9]{1,40}$' then e->>'icon' end
         )) order by n), '[]'::jsonb)
  into v_fields
  from jsonb_array_elements(case when jsonb_typeof(p_clip->'fields') = 'array' then p_clip->'fields' else '[]'::jsonb end) with ordinality as t(e, n)
  where n <= 20 and jsonb_typeof(e) = 'object'
    and jsonb_typeof(e->'label') = 'string' and jsonb_typeof(e->'value') = 'string';

  v_id := gen_random_uuid();

  insert into public.items (id, user_id, kind, data, updated_at, deleted)
  values (
    v_id, v_user, 'clip',
    jsonb_build_object(
      'id', v_id,
      'url', v_url,
      'title', v_title,
      'description', left(coalesce(p_clip->>'description', ''), 2000),
      'note', v_note,
      'image', case when p_clip->>'image' ~* '^https?://[^\s]+$' then left(p_clip->>'image', 2048) end,
      'snapshot', case when p_clip->>'snapshot' ~* '^https?://[^\s]+$' then left(p_clip->>'snapshot', 2048) end,
      'favicon', case when p_clip->>'favicon' ~* '^https?://[^\s]+$' then left(p_clip->>'favicon', 2048) end,
      'site', nullif(left(p_clip->>'site', 120), ''),
      'author', nullif(left(p_clip->>'author', 120), ''),
      'publishedAt', case when p_clip->>'publishedAt' ~ '^\d{4}-\d{2}-\d{2}[0-9T:.+\-Z]{0,30}$' then p_clip->>'publishedAt' end,
      'type', v_type,
      'typeLocked', false,
      'folderId', null,
      'tagIds', '[]'::jsonb,
      'pinned', false,
      'favorite', false,
      'loggedAt', null,
      'trashedAt', null,
      'device', 'Atalho do iPhone',
      'fields', v_fields,
      'attachment', null,
      'edited', '[]'::jsonb,
      'broken', coalesce(p_clip->>'broken', '') = 'true',
      'blocked', coalesce(p_clip->>'blocked', '') = 'true',
      'createdAt', v_stamp,
      'updatedAt', v_stamp,
      'openedAt', null
    ),
    v_now, false
  );

  return jsonb_build_object('id', v_id, 'title', v_title, 'duplicate', false);
end $$;

revoke all on function public.save_clip_with_key(text, jsonb) from public;
revoke all on function public.check_capture_key(text) from public;
grant execute on function public.save_clip_with_key(text, jsonb) to anon, authenticated;
grant execute on function public.check_capture_key(text) to anon, authenticated;
