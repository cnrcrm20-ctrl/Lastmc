/**
 * MySQL depolama katmanı: connection pooling, prepared statement, zaman aşımı.
 * Yalnızca `lastmc_` ön ekli tabloları oluşturur/okur/yazar.
 */
import type { ReleaseRecord } from '@lastmc/contracts';
import { nowIso } from '@lastmc/shared';
import mysql from 'mysql2/promise';
import type { ApiEnv } from '../env';
import { migrationPlan, MIGRATIONS } from './migrations';
import type { AuditRecord, DocKey, DocumentStore, StoredDoc } from './types';

export class MySqlStore implements DocumentStore {
  readonly driver = 'mysql' as const;
  readonly tablePrefix: string;
  private pool: mysql.Pool | null = null;
  private readonly cfg: ApiEnv['mysql'];

  constructor(cfg: ApiEnv['mysql']) {
    this.cfg = cfg;
    this.tablePrefix = cfg.tablePrefix;
  }

  private get p(): mysql.Pool {
    if (!this.pool) throw new Error('MySQL bağlantısı başlatılmadı');
    return this.pool;
  }

  async init(): Promise<void> {
    this.pool = mysql.createPool({
      host: this.cfg.host,
      port: this.cfg.port,
      user: this.cfg.user,
      password: this.cfg.password,
      database: this.cfg.database,
      waitForConnections: true,
      connectionLimit: this.cfg.connectionLimit,
      connectTimeout: this.cfg.connectTimeoutMs,
      charset: 'utf8mb4',
      timezone: 'Z',
      namedPlaceholders: false,
      multipleStatements: false,
      // MySQL 8+ varsayılanı caching_sha2_password; TLS'siz bağlantıda RSA anahtarı gerekir.
      allowPublicKeyRetrieval: true,
    });
    const conn = await this.pool.getConnection();
    try {
      await conn.ping();
    } finally {
      conn.release();
    }
  }

  /** Bağlantı testi (kurulum ekranı için) — parola geri dönmez. */
  static async testConnection(cfg: ApiEnv['mysql']): Promise<{ ok: boolean; serverVersion?: string; error?: string }> {
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        database: cfg.database,
        connectTimeout: cfg.connectTimeoutMs,
      });
      const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT VERSION() AS v');
      return { ok: true, serverVersion: String(rows[0]?.v ?? 'bilinmiyor') };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    } finally {
      await conn?.end().catch(() => undefined);
    }
  }

  private async migrationIds(): Promise<string[]> {
    const [rows] = await this.p.query<mysql.RowDataPacket[]>(
      `SELECT \`id\` FROM \`${this.tablePrefix}migrations\``,
    ).catch(() => [[] as mysql.RowDataPacket[]]);
    return (rows as mysql.RowDataPacket[]).map((r) => String(r.id));
  }

  async planMigrations() {
    await this.ensureMigrationTable();
    const applied = await this.migrationIds();
    const plan = migrationPlan(this.tablePrefix, applied);
    return { applied: plan.applied, pending: plan.pending, statements: plan.statements };
  }

  private async ensureMigrationTable(): Promise<void> {
    await this.p.query(
      `CREATE TABLE IF NOT EXISTS \`${this.tablePrefix}migrations\` (
        \`id\` VARCHAR(80) NOT NULL,
        \`applied_at\` DATETIME NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );
  }

  /** Şema doğrulaması yapılmadan hiçbir tablo oluşturulmaz; bu çağrı panelden onaylanır. */
  async applyMigrations(): Promise<{ applied: string[] }> {
    await this.ensureMigrationTable();
    const appliedIds = await this.migrationIds();
    const applied: string[] = [];
    for (const migration of MIGRATIONS) {
      if (appliedIds.includes(migration.id)) continue;
      for (const statement of migration.statements(this.tablePrefix)) {
        await this.p.query(statement);
      }
      await this.p.query(`INSERT INTO \`${this.tablePrefix}migrations\` (\`id\`, \`applied_at\`) VALUES (?, ?)`, [
        migration.id,
        new Date(),
      ]);
      applied.push(migration.id);
    }
    return { applied };
  }

  async getDoc<T>(key: DocKey): Promise<StoredDoc<T> | null> {
    const [rows] = await this.p.query<mysql.RowDataPacket[]>(
      `SELECT \`body\`, \`revision\`, \`updated_at\` FROM \`${this.tablePrefix}documents\` WHERE \`doc_key\` = ? LIMIT 1`,
      [key],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      value: JSON.parse(String(row.body)) as T,
      revision: Number(row.revision),
      updatedAt: new Date(row.updated_at as Date).toISOString(),
    };
  }

  async putDoc(key: DocKey, value: unknown): Promise<StoredDoc<unknown>> {
    const now = new Date();
    await this.p.query(
      `INSERT INTO \`${this.tablePrefix}documents\` (\`doc_key\`, \`body\`, \`revision\`, \`updated_at\`)
       VALUES (?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE \`body\` = VALUES(\`body\`), \`revision\` = \`revision\` + 1, \`updated_at\` = VALUES(\`updated_at\`)`,
      [key, JSON.stringify(value), now],
    );
    const stored = await this.getDoc(key);
    return stored ?? { value, revision: 1, updatedAt: now.toISOString() };
  }

  async listReleases(): Promise<ReleaseRecord[]> {
    const [rows] = await this.p.query<mysql.RowDataPacket[]>(
      `SELECT \`body\` FROM \`${this.tablePrefix}releases\` ORDER BY \`created_at\` DESC`,
    );
    return rows.map((r) => JSON.parse(String(r.body)) as ReleaseRecord);
  }

  async getRelease(version: string): Promise<ReleaseRecord | null> {
    const [rows] = await this.p.query<mysql.RowDataPacket[]>(
      `SELECT \`body\` FROM \`${this.tablePrefix}releases\` WHERE \`version\` = ? LIMIT 1`,
      [version],
    );
    const row = rows[0];
    return row ? (JSON.parse(String(row.body)) as ReleaseRecord) : null;
  }

  async putRelease(record: ReleaseRecord): Promise<void> {
    await this.p.query(
      `INSERT INTO \`${this.tablePrefix}releases\` (\`version\`, \`status\`, \`body\`, \`created_at\`)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE \`status\` = VALUES(\`status\`), \`body\` = VALUES(\`body\`)`,
      [record.version, record.status, JSON.stringify(record), new Date(record.created_at)],
    );
  }

  async appendAudit(record: AuditRecord): Promise<void> {
    await this.p.query(
      `INSERT INTO \`${this.tablePrefix}audit\` (\`at\`, \`scope\`, \`action\`, \`detail\`, \`ip\`) VALUES (?, ?, ?, ?, ?)`,
      [new Date(record.at), record.scope, record.action, record.detail.slice(0, 500), record.ip ?? null],
    );
  }

  async countAudit(): Promise<number> {
    const [rows] = await this.p.query<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS c FROM \`${this.tablePrefix}audit\``,
    );
    return Number(rows[0]?.c ?? 0);
  }

  async close(): Promise<void> {
    await this.pool?.end().catch(() => undefined);
    this.pool = null;
  }

  /** Panelde gösterilecek durum bilgisi (parola yok). */
  describe(): { driver: string; host: string; database: string; prefix: string; startedAt: string } {
    return {
      driver: 'mysql',
      host: `${this.cfg.host}:${this.cfg.port}`,
      database: this.cfg.database,
      prefix: this.tablePrefix,
      startedAt: nowIso(),
    };
  }
}
