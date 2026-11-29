create table assistant_usage (
  owner text not null,
  day date not null,
  tokens int not null default 0,
  primary key (owner, day)
);
