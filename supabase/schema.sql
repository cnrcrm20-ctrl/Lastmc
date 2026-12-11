-- LastMC — işletme verisi (Supabase / PostgreSQL)
-- Uygulandı: proje "lastmc" (eu-central-1). Bu dosya aynı şemayı yeniden kurmak içindir.
-- Müşterinin kendi MySQL'i bu şemadan bağımsızdır; orada yalnızca SELECT yapılır.

create table if not exists lastmc_documents (
  doc_key text primary key,
  body jsonb not null,
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists lastmc_releases (
  version text primary key,
  status text not null,
  body jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists lastmc_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  scope text not null,
  action text not null,
  detail text not null,
  ip text
);

create table if not exists lastmc_media (
  id bigserial primary key,
  file_name text not null,
  mime text,
  size bigint,
  sha256 text,
  created_at timestamptz not null default now()
);

create table if not exists lastmc_migrations (
  id text primary key,
  applied_at timestamptz not null default now()
);

-- RLS açık: anon/publishable anahtar hiçbir satırı okuyamaz. API service_role kullanır.
alter table lastmc_documents enable row level security;
alter table lastmc_releases enable row level security;
alter table lastmc_audit enable row level security;
alter table lastmc_media enable row level security;
alter table lastmc_migrations enable row level security;

create index if not exists lastmc_releases_created_idx on lastmc_releases (created_at desc);
create index if not exists lastmc_audit_at_idx on lastmc_audit (at desc);
