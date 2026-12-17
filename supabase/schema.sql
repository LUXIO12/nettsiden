create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.saved_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('free', 'premium')),
  areas jsonb not null check (jsonb_typeof(areas) = 'array'),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  result_id uuid not null,
  token_hash text not null unique check (length(token_hash) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  foreign key (result_id, user_id)
    references public.saved_results (id, user_id)
    on delete cascade
);

alter table public.saved_results enable row level security;
alter table public.share_links enable row level security;

revoke all on public.saved_results from anon, authenticated;
revoke all on public.share_links from anon, authenticated;
grant select, insert, delete on public.saved_results to authenticated;
grant select, insert, update, delete on public.share_links to authenticated;

drop policy if exists "Users can read their saved results" on public.saved_results;
create policy "Users can read their saved results"
  on public.saved_results for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can save their own results" on public.saved_results;
create policy "Users can save their own results"
  on public.saved_results for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their saved results" on public.saved_results;
create policy "Users can delete their saved results"
  on public.saved_results for delete to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own share links" on public.share_links;
create policy "Users can read their own share links"
  on public.share_links for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create share links for their results" on public.share_links;
create policy "Users can create share links for their results"
  on public.share_links for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can revoke their own share links" on public.share_links;
create policy "Users can revoke their own share links"
  on public.share_links for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own share links" on public.share_links;
create policy "Users can delete their own share links"
  on public.share_links for delete to authenticated
  using (auth.uid() = user_id);

create or replace function public.get_shared_result(p_token text)
returns table (tier text, areas jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select result.tier, result.areas, result.created_at
  from public.share_links as link
  join public.saved_results as result
    on result.id = link.result_id
   and result.user_id = link.user_id
  where link.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and link.revoked_at is null
    and link.expires_at > now()
  limit 1;
$$;

revoke all on function public.get_shared_result(text) from public;
grant execute on function public.get_shared_result(text) to anon, authenticated;
