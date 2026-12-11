/**
 * İki ayrı panel = iki ayrı kimlik. Oturumlar birbirine karışmaz.
 * Şifreler yalnızca scrypt hash olarak tutulur; hiçbir uç nokta şifreyi geri döndürmez.
 */
import { hashPassword, randomToken, verifyPassword } from '@lastmc/shared/node';
import type { PanelScope } from '@lastmc/contracts';
import type { ApiEnv } from '../env';
import type { DocumentStore } from '../store';

export interface Session {
  token: string;
  csrf: string;
  scope: PanelScope;
  createdAt: number;
  expiresAt: number;
}

interface StoredCredentials {
  owner?: string;
  customer?: string;
}

const MAX_SESSIONS = 200;

export class AuthService {
  private sessions = new Map<string, Session>();
  private readonly ttlMs: number;
  private credentials: StoredCredentials = {};

  constructor(
    private readonly env: ApiEnv,
    private readonly store: DocumentStore,
  ) {
    this.ttlMs = env.sessionTtlHours * 3600_000;
  }

  async init(): Promise<void> {
    const stored = await this.store.getDoc<StoredCredentials>('credentials').catch(() => null);
    this.credentials = stored?.value ?? {};
    // Env'de düz metin varsa boot'ta hash'lenir (hiçbir yerde plain saklanmaz).
    if (!this.credentials.owner && this.env.ownerPassword) {
      this.credentials.owner = await this.normalize(this.env.ownerPassword);
    }
    if (!this.credentials.customer && this.env.customerPassword) {
      this.credentials.customer = await this.normalize(this.env.customerPassword);
    }
  }

  private async normalize(secret: string): Promise<string> {
    return secret.startsWith('scrypt$') ? secret : await hashPassword(secret);
  }

  isConfigured(scope: PanelScope): boolean {
    return Boolean(this.credentials[scope]);
  }

  async login(scope: PanelScope, password: string): Promise<Session | null> {
    const hash = this.credentials[scope];
    if (!hash) return null;
    const ok = await verifyPassword(password, hash);
    if (!ok) return null;

    const now = Date.now();
    const session: Session = {
      token: randomToken(32),
      csrf: randomToken(24),
      scope,
      createdAt: now,
      expiresAt: now + this.ttlMs,
    };
    this.sessions.set(session.token, session);
    this.prune();
    return session;
  }

  logout(token: string | undefined): void {
    if (token) this.sessions.delete(token);
  }

  getSession(token: string | undefined): Session | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  async changePassword(scope: PanelScope, currentPassword: string, newPassword: string): Promise<boolean> {
    const hash = this.credentials[scope];
    if (!hash) return false;
    if (!(await verifyPassword(currentPassword, hash))) return false;
    this.credentials[scope] = await hashPassword(newPassword);
    await this.store.putDoc('credentials', { ...this.credentials });
    // Şifre değişince o panele ait tüm oturumlar kapanır.
    for (const [token, session] of this.sessions) {
      if (session.scope === scope) this.sessions.delete(token);
    }
    return true;
  }

  private prune(): void {
    if (this.sessions.size <= MAX_SESSIONS) return;
    const entries = [...this.sessions.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
    for (const [token] of entries.slice(0, this.sessions.size - MAX_SESSIONS)) this.sessions.delete(token);
  }

  sessionCount(): number {
    return this.sessions.size;
  }
}

export const SESSION_COOKIE: Record<PanelScope, string> = {
  owner: 'lastmc_owner_session',
  customer: 'lastmc_customer_session',
};

export const CSRF_COOKIE = 'lastmc_csrf';
