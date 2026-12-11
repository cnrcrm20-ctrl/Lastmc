import type { Logger } from '@lastmc/shared';
import type { ApiEnv } from '../env';
import { AuthService } from '../services/auth';
import { AuditService } from '../services/audit';
import { CustomerDbService } from '../services/customer-db';
import { ReleaseService } from '../services/releases';
import { SettingsService } from '../services/settings';
import type { DocumentStore } from '../store';

export interface AppContext {
  env: ApiEnv;
  log: Logger;
  store: DocumentStore;
  auth: AuthService;
  settings: SettingsService;
  releases: ReleaseService;
  audit: AuditService;
  customerDb: CustomerDbService;
  version: string;
  startedAt: number;
}
