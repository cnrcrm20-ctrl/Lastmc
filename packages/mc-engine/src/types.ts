/** Motor olayları ve seçenekleri — UI'dan bağımsız sözleşme. */
export type EngineStage =
  | 'resolving'
  | 'checking'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'resourcepack'
  | 'launching'
  | 'done'
  | 'error';

export interface ProgressUpdate {
  stage: EngineStage;
  /** 0-100 arası gerçek ilerleme (tamamlanmadan 100 olmaz). */
  percent: number;
  filesDone: number;
  filesTotal: number;
  bytesReceived: number;
  bytesTotal: number;
  /** Saniyedeki bayt (hareketli ortalama). */
  bytesPerSecond: number;
  message: string;
}

export interface LaunchRequest {
  /** Örn. C:\Users\x\AppData\Roaming\lastmc */
  rootDir: string;
  versionId: string;
  nickname: string;
  maxMemoryMb: number;
  /** Sunucuya otomatik bağlanmak için (opsiyonel). */
  server?: { host: string; port: number } | null;
  javaPath?: string | null;
  /** Ek JVM argümanları. */
  extraJvmArgs?: string[];
}

export interface LaunchResult {
  pid: number | null;
  command: string;
  gameDir: string;
  logPath: string;
}

export type ProgressSink = (update: ProgressUpdate) => void;
