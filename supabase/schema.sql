-- Run this in Supabase: Project > SQL Editor > New Query

create extension if not exists pgcrypto;

create table if not exists votes (
  id uuid primary key default gen_random_uuid(),
  url text not null,
  element_selector text not null default '',
  snippet text not null default '',
  user_id text not null,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  unique (url, element_selector, user_id)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  url text not null,
  element_selector text not null default '',
  snippet text not null default '',
  parent_id uuid references comments(id) on delete cascade,
  user_id text not null,
  display_name text,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists votes_url_idx on votes (url);
create index if not exists comments_url_idx on comments (url);
create index if not exists comments_parent_idx on comments (parent_id);

alter table votes enable row level security;
alter table comments enable row level security;

-- MVP policies: anyone with the anon key can read and write.
-- There is no real per-user auth yet (see README "Known limitations"),
-- so these policies don't attempt to restrict writes to "your own" rows.
create policy "public read votes" on votes for select using (true);
create policy "public write votes" on votes for insert with check (true);
create policy "public update votes" on votes for update using (true);

create policy "public read comments" on comments for select using (true);
create policy "public write comments" on comments for insert with check (true);

-- Migration note: if you already ran an earlier version of this schema
-- (before the "snippet" column existed), run this instead of recreating tables:
--   alter table votes add column if not exists snippet text not null default '';
--   alter table comments add column if not exists snippet text not null default '';
