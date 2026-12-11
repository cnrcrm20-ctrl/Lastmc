/**
 * Migration tanımları.
 *
 * KURALLAR (şartname 16):
 *  - Yalnızca kendi `lastmc_` ön ekli tablolarımızı oluşturur.
 *  - Mevcut tablolara DOKUNMAZ, DROP/ALTER yok.
 *  - Şema doğrulanmadan otomatik çalışmaz; panelden onay gerekir.
 */
export interface Migration {
  id: string;
  description: string;
  statements: (prefix: string) => string[];
}

export const MIGRATIONS: Migration[] = [
  {
    id: '001_documents',
    description: 'Yapılandırma/duyuru/sürüm/paket doküman tablosu',
    statements: (p) => [
      `CREATE TABLE IF NOT EXISTS \`${p}documents\` (
        \`doc_key\` VARCHAR(64) NOT NULL,
        \`body\` LONGTEXT NOT NULL,
        \`revision\` INT NOT NULL DEFAULT 1,
        \`updated_at\` DATETIME NOT NULL,
        PRIMARY KEY (\`doc_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: '002_releases',
    description: 'Launcher sürüm kayıtları (draft/published/revoked)',
    statements: (p) => [
      `CREATE TABLE IF NOT EXISTS \`${p}releases\` (
        \`version\` VARCHAR(40) NOT NULL,
        \`status\` VARCHAR(16) NOT NULL,
        \`body\` LONGTEXT NOT NULL,
        \`created_at\` DATETIME NOT NULL,
        PRIMARY KEY (\`version\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: '003_audit',
    description: 'İşlem kayıtları (arayüzde gösterilmez)',
    statements: (p) => [
      `CREATE TABLE IF NOT EXISTS \`${p}audit\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`at\` DATETIME NOT NULL,
        \`scope\` VARCHAR(16) NOT NULL,
        \`action\` VARCHAR(80) NOT NULL,
        \`detail\` VARCHAR(500) NOT NULL,
        \`ip\` VARCHAR(64) NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: '004_media',
    description: 'Yüklenen görsel/EXE dosyalarının kaydı',
    statements: (p) => [
      `CREATE TABLE IF NOT EXISTS \`${p}media\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`file_name\` VARCHAR(160) NOT NULL,
        \`sha256\` CHAR(64) NOT NULL,
        \`size\` BIGINT UNSIGNED NOT NULL,
        \`mime\` VARCHAR(120) NOT NULL,
        \`created_at\` DATETIME NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
];

export function migrationPlan(prefix: string, appliedIds: readonly string[]) {
  const applied = [...appliedIds];
  const pending = MIGRATIONS.filter((m) => !applied.includes(m.id)).map((m) => m.id);
  const statements = MIGRATIONS.filter((m) => !applied.includes(m.id)).flatMap((m) => m.statements(prefix));
  return { applied, pending, statements };
}
