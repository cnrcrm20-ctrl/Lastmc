import type {
  Announcement,
  CustomerDbConfig,
  ReleaseRecord,
  ResourcePack,
  Settings,
  VersionEntry,
} from '@lastmc/contracts';

export interface Overview {
  panel: 'owner' | 'customer';
  settings: Settings;
  versions: VersionEntry[];
  announcements: Announcement[];
  resourcePack: ResourcePack | null;
  customerDb: CustomerDbConfig & { hasPassword: boolean };
  releases: ReleaseRecord[];
  capabilities: {
    editableSettings: string[];
    canManageReleases: boolean;
    canChangeStatus: boolean;
    canManageCustomerDb: boolean;
  };
  environment: {
    version: string;
    storageDriver: string;
    devStorage: boolean;
    dbReachable: boolean;
    schemaPending: string[];
    updateKeyConfigured: boolean;
    publicOrigin: string;
    serverTime: string;
  };
}

export interface MeResponse {
  scope: 'owner' | 'customer';
  authenticated: boolean;
  configured: boolean;
  storageDriver: string;
  version: string;
}
