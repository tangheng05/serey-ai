alter table conversations add column version integer not null default 0;
alter table conversations add column busy_until timestamptz;
