/**
 * Müşterinin kendi MySQL'i — OPSİYONEL ek katman.
 *
 * Sınırlar:
 *  - Asla kaynak-of-truth değildir (config/duyuru/kill switch bizim DB'mizde kalır).
 *  - Yalnızca SELECT yapılır; müşterinin şemasına yazılmaz.
 *  - Parola AES-256-GCM ile şifrelenip saklanır, hiçbir yanıtta geri dönmez.
 *  - Tablo/kolon adları beyaz liste regex'i ile doğrulanır (SQL injection engeli).
 */
import { CUSTOMER_DB_IDENTIFIER, DEFAULT_CUSTOMER_DB, type CustomerDbConfig } from '@lastmc/contracts';
import type { Logger } from '@lastmc/shared';
import { decryptSecret, encryptSecret } from '@lastmc/shared/node';
import mysql from 'mysql2/promise';
import type { ApiEnv } from '../env';
import type { DocumentStore } from '../store';

interface StoredCustomerDb {
  config: CustomerDbConfig & { passwordCipher?: string };
}

export class CustomerDbService {
  constructor(
    private readonly store: DocumentStore,
    private readonly env: ApiEnv,
    private readonly log: Logger,
  ) {}

  async getConfig(): Promise<CustomerDbConfig & { hasPassword: boolean }> {
    const doc = await this.store.getDoc<StoredCustomerDb>('customerDb').catch(() => null);
    if (!doc?.value?.config) return { ...DEFAULT_CUSTOMER_DB, hasPassword: false };
    const { passwordCipher, ...rest } = doc.value.config;
    return { ...DEFAULT_CUSTOMER_DB, ...rest, password: '', hasPassword: Boolean(passwordCipher) };
  }

  async saveConfig(input: CustomerDbConfig): Promise<void> {
    for (const identifier of [input.table, input.nicknameColumn]) {
      if (identifier && !CUSTOMER_DB_IDENTIFIER.test(identifier)) {
        throw Object.assign(new Error('Tablo/kolon adı geçersiz (yalnızca harf, rakam, _)'), {
          code: 'validation_failed',
        });
      }
    }
    const previous = await this.store.getDoc<StoredCustomerDb>('customerDb').catch(() => null);
    const passwordCipher = input.password
      ? encryptSecret(input.password, this.env.secretKey)
      : previous?.value?.config?.passwordCipher;

    const stored: StoredCustomerDb = {
      config: { ...input, password: '', passwordCipher },
    };
    await this.store.putDoc('customerDb', stored);
  }

  private async passwordOf(): Promise<string | null> {
    const doc = await this.store.getDoc<StoredCustomerDb>('customerDb').catch(() => null);
    const cipher = doc?.value?.config?.passwordCipher;
    if (!cipher) return null;
    return decryptSecret(cipher, this.env.secretKey);
  }

  async testConnection(candidate?: CustomerDbConfig & { password?: string }): Promise<{ ok: boolean; error?: string; serverVersion?: string }> {
    const stored = await this.getConfig();
    const password = candidate?.password || (await this.passwordOf()) || '';
    const host = candidate?.host || stored.host;
    const port = candidate?.port || stored.port;
    const database = candidate?.database || stored.database;
    const user = candidate?.user || stored.user;
    if (!host || !database || !user) return { ok: false, error: 'Host, veritabanı ve kullanıcı zorunlu' };

    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection({
        host,
        port,
        user,
        password,
        database,
        connectTimeout: 8000,
        allowPublicKeyRetrieval: true,
        ssl: (candidate?.ssl ?? stored.ssl) ? { rejectUnauthorized: false } : undefined,
      });
      const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT VERSION() AS v');
      return { ok: true, serverVersion: String(rows[0]?.v ?? '-') };
    } catch (err) {
      this.log.warn('Müşteri MySQL testi başarısız', { error: (err as Error).message });
      return { ok: false, error: (err as Error).message };
    } finally {
      await conn?.end().catch(() => undefined);
    }
  }

  /** Nickname sahibinin müşteri tablosunda olup olmadığını kontrol eder. */
  async nicknameExists(nickname: string): Promise<{ checked: boolean; exists: boolean; error?: string }> {
    const cfg = await this.getConfig();
    if (!cfg.enabled || !cfg.verifyNickname) return { checked: false, exists: true };
    if (!CUSTOMER_DB_IDENTIFIER.test(cfg.table) || !CUSTOMER_DB_IDENTIFIER.test(cfg.nicknameColumn)) {
      return { checked: true, exists: false, error: 'Tablo/kolon yapılandırması geçersiz' };
    }
    const password = (await this.passwordOf()) ?? '';
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password,
        database: cfg.database,
        connectTimeout: 6000,
        ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined,
      });
      // Tablo/kolon adları regex ile doğrulandı, değer prepared statement ile bağlanıyor.
      const sql = `SELECT 1 FROM \`${cfg.table}\` WHERE \`${cfg.nicknameColumn}\` = ? LIMIT 1`;
      const [rows] = await conn.query<mysql.RowDataPacket[]>(sql, [nickname]);
      return { checked: true, exists: rows.length > 0 };
    } catch (err) {
      return { checked: true, exists: false, error: (err as Error).message };
    } finally {
      await conn?.end().catch(() => undefined);
    }
  }
}
