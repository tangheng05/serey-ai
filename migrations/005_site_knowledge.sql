create table site_knowledge (
  id int primary key default 1 check (id = 1),
  version text not null,
  fetched_at timestamptz not null default now(),
  payload jsonb not null
);
