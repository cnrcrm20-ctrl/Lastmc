import { nowIso, type Logger } from '@lastmc/shared';
import type { DocumentStore } from '../store';

/** İşlem kayıtları yalnızca sunucu tarafında tutulur (arayüzde gösterilmez). */
export class AuditService {
  constructor(
    private readonly store: DocumentStore,
    private readonly log: Logger,
  ) {}

  async record(scope: 'owner' | 'customer' | 'system', action: string, detail: unknown, ip?: string): Promise<void> {
    const text = typeof detail === 'string' ? detail : JSON.stringify(detail ?? {});
    try {
      await this.store.appendAudit({ at: nowIso(), scope, action, detail: text, ip });
    } catch (err) {
      this.log.error('Audit kaydı yazılamadı', { action, error: (err as Error).message });
    }
  }
}
