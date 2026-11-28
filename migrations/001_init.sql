create table conversations (
  id uuid primary key,
  owner text not null,
  pack text not null,
  messages jsonb not null default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index conversations_updated_at_idx on conversations (updated_at);

create table feedback (
  id bigserial primary key,
  conversation_id uuid references conversations on delete cascade,
  message_id text not null,
  rating smallint not null check (rating in (-1, 1)),
  comment text,
  created_at timestamptz default now()
);

create table action_log (
  id bigserial primary key,
  conversation_id uuid,
  owner text not null,
  tool text not null,
  input jsonb,
  output jsonb,
  created_at timestamptz default now()
);
