create table user_memory (
  id bigserial primary key,
  username text not null,
  note text not null,
  created_at timestamptz not null default now()
);

create index user_memory_username_idx on user_memory (username);
