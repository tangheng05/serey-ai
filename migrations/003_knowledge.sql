create extension if not exists vector;

create table knowledge_chunks (
  id text primary key,
  pack text not null,
  lang text not null,
  source text not null,
  title text not null,
  heading text not null default '',
  body text not null,
  hash text not null,
  model text not null,
  embedding halfvec(1024) not null,
  tsv tsvector generated always as (
    setweight(to_tsvector('simple', title || ' ' || heading), 'A')
    || to_tsvector('simple', body)
    || to_tsvector('english', body)
  ) stored,
  updated_at timestamptz not null default now()
);

create index knowledge_chunks_embedding_idx on knowledge_chunks using hnsw (embedding halfvec_cosine_ops);
create index knowledge_chunks_tsv_idx on knowledge_chunks using gin (tsv);
create index knowledge_chunks_pack_lang_idx on knowledge_chunks (pack, lang);
