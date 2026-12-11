import type { ApiEnv } from '../env';
import { FileStore } from './file';
import { MySqlStore } from './mysql';
import { SupabaseStore } from './supabase';
import type { DocumentStore } from './types';

export type { DocumentStore } from './types';

/**
 * Depo seçimi açıkça yapılır: `STORAGE_DRIVER` ne diyorsa o kullanılır.
 * Sessizce başka bir veritabanına düşülmez (şartname 16).
 */
export function createStore(env: ApiEnv): DocumentStore {
  if (env.storageDriver === 'file') return new FileStore(env.uploadDir);
  if (env.storageDriver === 'supabase') return new SupabaseStore(env.supabase);
  return new MySqlStore(env.mysql);
}

export { MySqlStore, FileStore, SupabaseStore };
