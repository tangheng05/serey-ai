create table data_consent (
  id bigserial primary key,
  username text not null,
  community_id bigint not null,
  scope text not null,
  granted_at timestamptz not null default now(),
  unique (username, community_id, scope)
);
