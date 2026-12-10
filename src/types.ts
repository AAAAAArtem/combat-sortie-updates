export type SortieOutcome =
  | 'Ціль уражено'
  | 'Виліт триває'
  | 'Повернення БпЛА'
  | 'Втрата борту'
  | 'Зрив завдання';

export type SortieSource = 'Ручний ввід' | 'Excel імпорт' | 'Google Таблиця';

export type TargetStatus =
  | 'Активна'
  | 'Ціль знищено'
  | 'Ціль пошкоджено'
  | 'Ціль подавлено'
  | 'Ціль не уражено'
  | 'Потребує дорозвідки'
  | 'Місію скасовано';

export interface MissionConfig {
  id: string; // e.g. EVT-003
  name: string; // Mission name
  coordinates: string; // Static MGRS e.g. 37T CP 29261 03443
  locked: boolean;
  inSector?: string;
  targetStatus?: TargetStatus;
  completedAt?: string;
  activatedAt?: string;
}

export interface ReconstructedMissionProfile {
  id: string;
  name: string;
  coordinates: string;
  inSector: string;
  targetStatus: TargetStatus;
  locked: boolean;
  activatedAt?: string;
  completedAt?: string;
  isActive: boolean;
  isCompleted: boolean;
  isWorkspacePrimary: boolean;
  lastActivityTs: string;
  sortiesCount: number;
  dispatchedTotal: number;
  completedHitsTotal: number;
  missedHitsTotal: number;
  brigadesList: string[];
  rows: CrewOperationRow[];
}

export interface SortieRecord {
  id: string;
  missionId?: string;
  missionName?: string;
  entryTimestamp: string; // ISO string when data was entered into the app
  entryTimeFormatted: string; // DD.MM.YYYY, HH:MM:SS
  sortieTime: string; // Time of sortie execution (DD.MM.YYYY HH:MM or HH:MM)
  brigade: string;
  crew: string;
  munition: string;
  dispatchedSorties: number;
  dispatchedAmmo: number;
  completedSorties: number;
  completedHits: number;
  missedHits?: number;
  outcome: SortieOutcome;
  sector: string; // Static mission MGRS coordinates
  inSector?: string; // Brigade holding the sector («В смузі»)
  notes: string;
  source: SortieSource;
  syncedToSheets: boolean;
  sheetsRowSyncedAt?: string;
  hasCorrection?: boolean;
  lastCorrectionNote?: string;
}

export type EventCategory =
  | 'екіпажі'
  | 'засіб'
  | 'відправлено'
  | 'влучання'
  | 'не влучання'
  | 'виліт'
  | 'ураження'
  | 'боєприпас'
  | 'тривога'
  | 'імпорт'
  | 'синхронізація'
  | 'система';

export interface EventLogEntry {
  id: string;
  timestamp: string; // ISO
  timeFormatted: string; // HH:MM:SS
  dateFormatted: string; // DD.MM.YYYY
  category: EventCategory;
  title: string;
  details: string;
  brigade?: string;
  crew?: string;
  munition?: string;
  missionId?: string;
  missionName?: string;
  coordinates?: string;
  severity: 'normal' | 'success' | 'warning' | 'alert';
}

export interface ChannelStatus {
  id: string;
  label: string;
  statusText: string;
  state: 'ok' | 'warning' | 'alert';
}

export interface GoogleSheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export type WorkspaceRole = 'admin' | 'operator' | 'viewer';

export interface SheetMetaConfig {
  spreadsheetId: string | null;
  spreadsheetName: string | null;
  sheetTab: string;
  autoSync: boolean;
}

export interface CrewOperationRow {
  id: string;
  brigade: string;
  crew: string;
  declaredSorties: number;
  declaredAmmo: number;
  dispatchedSorties: number;
  dispatchedAmmo: number;
  completedSorties: number;
  completedHits: number;
  missedHits: number;
  munition: string;
  outcome: SortieOutcome;
  sector: string;
  notes: string;
  sortieTime: string;
}

export interface WorkspaceDocument {
  id: string;
  name: string;
  code: string;
  description?: string;
  chevronDataUrl?: string | null;
  createdBy: string;
  dutyOfficer: string;
  mission: MissionConfig;
  brigades: string[];
  crews: string[];
  munitions: string[];
  channels: ChannelStatus[];
  operationalRows?: CrewOperationRow[];
  sheetConfig?: SheetMetaConfig;
}

export interface UserMembership {
  workspaceId: string;
  workspaceName: string;
  workspaceCode: string;
  role: WorkspaceRole;
  joinedAtMs?: number;
}

export interface WorkspaceMember {
  uid: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  inviteType: 'creator' | 'admin' | 'email' | 'code';
  invitedBy?: string;
  inviteRef?: string;
  joinedAtMs?: number;
}

export interface EmailInviteRecord {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceCode: string;
  email: string;
  role: WorkspaceRole;
  status: 'pending' | 'accepted' | 'revoked';
  createdBy: string;
  expiresAtMs: number;
  createdAtMs?: number;
}

export interface InviteCodeRecord {
  code: string;
  workspaceId: string;
  workspaceName: string;
  workspaceCode: string;
  role: WorkspaceRole;
  active: boolean;
  maxUses: number;
  usedCount: number;
  createdBy: string;
  expiresAtMs: number;
  createdAtMs?: number;
}

export interface LocalMigrationSnapshot {
  mission: MissionConfig;
  sorties: SortieRecord[];
  events: EventLogEntry[];
  brigades: string[];
  crews: string[];
  munitions: string[];
  channels: ChannelStatus[];
  dutyOfficer: string;
}

export interface UpdateStatusPayload {
  state: 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message: string;
  releaseNotes?: string;
  driveFileId?: string;
  driveFileName?: string;
  driveFileSize?: number;
  expectedSha512?: string;
}

export interface ExternalGoogleAuthResult {
  accessToken: string;
  idToken?: string | null;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  uid?: string | null;
}

export interface DownloadUpdatePayload {
  url: string;
  fileName: string;
  version?: string;
  expectedSha512?: string;
  accessToken?: string;
}

export interface DesktopAPI {
  isDesktop: boolean;
  getAppVersion: () => Promise<string>;
  checkForUpdates: () => Promise<unknown>;
  downloadAvailableUpdate?: () => Promise<unknown>;
  installUpdate: () => Promise<void>;
  installFromFile?: () => Promise<{ ok: boolean; canceled?: boolean; error?: string }>;
  downloadUpdate?: (payload: DownloadUpdatePayload) => Promise<{ ok: boolean; error?: string }>;
  signInWithSystemBrowser?: (options?: {
    includeWorkspaceScopes?: boolean;
  }) => Promise<ExternalGoogleAuthResult>;
  getFeedUrl?: () => Promise<string>;
  setFeedUrl: (url: string) => Promise<{ ok: boolean }>;
  onUpdateStatus: (callback: (payload: UpdateStatusPayload) => void) => () => void;
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;
}

declare global {
  interface Window {
    desktopAPI?: DesktopAPI;
  }
}
