/**
 * Supabase (PostgreSQL) şeması — bizim tarafımız.
 *
 * Müşterinin kendi MySQL'i ayrıdır ve yalnızca nickname doğrulaması için
 * SELECT amaçlı kullanılır. Buradaki tablolar bizim işletme verimizdir.
 *
 * Not: PostgREST DDL çalıştırmaz. Tablolar Supabase SQL editöründe (veya
 * `supabase/migrations` ile) bir kez oluşturulur; API açılışta varlığını doğrular.
 */

export const SUPABASE_MIGRATIONS: Array<{ id: string; statements: (prefix: string) => string[] }> = [
  {
    id: '001_documents',
    statements: (p) => [
      `create table if not exists ${p}documents (
        doc_key text primary key,
        body jsonb not null,
        revision integer not null default 1,
        updated_at timestamptz not null default now()
      )`,
    ],
  },
  {
    id: '002_releases',
    statements: (p) => [
      `create table if not exists ${p}releases (
        version text primary key,
        status text not null,
        body jsonb not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )`,
      `create index if not exists ${p}releases_created_idx on ${p}releases (created_at desc)`,
    ],
  },
  {
    id: '003_audit',
    statements: (p) => [
      `create table if not exists ${p}audit (
        id bigserial primary key,
        at timestamptz not null default now(),
        scope text not null,
        action text not null,
        detail text not null,
        ip text
      )`,
      `create index if not exists ${p}audit_at_idx on ${p}audit (at desc)`,
    ],
  },
  {
    id: '004_media',
    statements: (p) => [
      `create table if not exists ${p}media (
        id bigserial primary key,
        file_name text not null,
        mime text,
        size bigint,
        sha256 text,
        created_at timestamptz not null default now()
      )`,
    ],
  },
];

/** RLS: yalnızca service_role anahtarı erişir; publishable anahtar hiçbir satırı göremez. */
export function supabaseRls(prefix: string): string[] {
  return ['documents', 'releases', 'audit', 'media'].map(
    (t) => `alter table ${prefix}${t} enable row level security`,
  );
}
