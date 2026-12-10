import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Calendar,
  CloudOff,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  HelpCircle,
  LayoutGrid,
  ListChecks,
  Maximize2,
  Menu,
  Minus,
  PackageCheck,
  Radio,
  Send,
  Sheet,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { EventFeedAndCombatLog } from './components/EventFeedAndCombatLog';
import { ExcelImportModal } from './components/ExcelImportModal';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { InstallerUpdaterModal } from './components/InstallerUpdaterModal';
import {
  isMissionConfigActive,
  MissionContextBar,
  MissionHistoryOption,
  MissionResetOptions,
} from './components/MissionContextBar';
import {
  computeCrewEngagementTotal,
  CrewOperationRow,
  OperationalPanels,
  SortieDraft,
} from './components/OperationalPanels';
import { SortiesTable } from './components/SortiesTable';
import { StatisticsDashboard } from './components/StatisticsDashboard';
import { LocalMigrationModal } from './components/LocalMigrationModal';
import { ROLE_LABELS, WorkspaceModal, WorkspaceModalTab } from './components/WorkspaceModal';
import {
  acceptEmailInvite,
  batchCreateSortiesDocs,
  clearEventsDocs,
  createEventDoc,
  createSortieDoc,
  createWorkspace,
  deleteEventDoc,
  deleteSortieDoc,
  formatFirestoreErrorForUser,
  getUserLastWorkspaceId,
  markSortiesSyncedDocs,
  migrateLocalDataToWorkspace,
  redeemInviteCode,
  sanitizeDocId,
  sanitizeOperationalRows,
  subscribeEvents,
  subscribeIncomingEmailInvites,
  subscribeSorties,
  subscribeUserMemberships,
  subscribeWorkspace,
  SyncMeta,
  testFirestoreConnection,
  updateEventDoc,
  updateSortieDoc,
  updateWorkspaceFields,
  updateWorkspaceProfile,
  upsertUserProfile,
} from './services/firestoreService';
import { useBackdropClose } from './utils/modalBackdrop';
import {
  createInitialEvents,
  createInitialSorties,
  DEFAULT_BRIGADES,
  DEFAULT_CHANNELS,
  DEFAULT_CREWS,
  DEFAULT_MISSION,
  DEFAULT_MUNITIONS,
} from './data/initialData';
import { exportSortiesToExcel } from './services/excelService';
import {
  clearAccessToken,
  connectGoogleWorkspace,
  getAccessToken,
  googleSignIn,
  initAuth,
  logoutGoogle,
} from './services/googleAuth';
import {
  appendSortiesToSheet,
  createCombatSpreadsheet,
  getSpreadsheetTabs,
  listDriveSpreadsheets,
  overwriteSheetWithSorties,
  readSortiesFromSheet,
} from './services/googleSheetsService';
import {
  ChannelStatus,
  EmailInviteRecord,
  EventCategory,
  EventLogEntry,
  GoogleSheetFile,
  LocalMigrationSnapshot,
  MissionConfig,
  SortieRecord,
  TargetStatus,
  UpdateStatusPayload,
  UserMembership,
  WorkspaceDocument,
  WorkspaceRole,
} from './types';
import { formatDateTimeUa, formatDateUa, formatTimeUa } from './utils/time';
import { maskCoordinatesInText, maskMgrsCoordinates } from './utils/coordinates';
import {
  buildReconstructedMissions,
  hasPendingOperationalInputs,
  normalizeMissionId,
} from './utils/missionReconstruction';
import {
  DEFAULT_UPDATE_FEED_URL,
  isUsableUpdateFeedUrl,
  RELEASE_VERSION,
} from './config/releaseConfig';

const ACTIVE_WORKSPACE_KEY = 'csc_active_workspace_id_v1';
const SELECTED_MISSION_PREFIX = 'csc_selected_mission_v1_';
const NEW_MISSION_SENTINEL = '__NEW__';
const MIGRATED_PREFIX = 'csc_migrated_ws_';
const DEFAULT_FIRESTORE_LIMIT = 500;

type WorkspaceTab = 'command' | 'registry' | 'summary' | 'events';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const STORAGE_KEYS = {
  mission: 'csc_mission_v1',
  sorties: 'csc_sorties_v2',
  events: 'csc_events_v3',
  draft: 'csc_draft_v1',
  brigades: 'csc_brigades_v1',
  crews: 'csc_crews_v1',
  munitions: 'csc_munitions_v2',
  channels: 'csc_channels_v1',
  officer: 'csc_officer_v1',
  sheetMeta: 'csc_sheet_meta_v1',
  updateUrl: 'csc_update_url_v1',
  lastExcel: 'csc_last_excel_v1',
  chevron: 'csc_unit_chevron_v1',
  localUnitProfile: 'csc_local_unit_profile_v1',
  homeRegistryCollapsed: 'csc_home_registry_collapsed_v1',
};

function createSortieId(): string {
  return `FLT-${Date.now().toString().slice(-6)}-${Math.random()
    .toString(36)
    .slice(2, 4)
    .toUpperCase()}`;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadInitialDraft(
  mission: MissionConfig,
  brigades: string[],
  crews: string[],
  munitions: string[]
): SortieDraft {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.draft);
    if (saved) {
      const parsed = JSON.parse(saved) as SortieDraft;
      if (Array.isArray(parsed?.rows) && parsed.rows.length > 0) {
        const normalizedRows = parsed.rows.map((r) => ({
          ...r,
          sector: mission.coordinates,
          completedHits: r.completedHits ?? r.completedSorties ?? 0,
          missedHits: r.missedHits ?? 0,
        }));
        const hasActive = normalizedRows.some((r) => r.id === parsed.activeRowId);
        return {
          rows: normalizedRows,
          activeRowId: hasActive ? parsed.activeRowId : normalizedRows[0].id,
        };
      }
    }
  } catch {
    // ignore invalid saved draft
  }

  const initialBrigade1 = brigades[0] || '161 ОМБр';
  const initialBrigade2 = brigades[1] || '31 ОМБр';
  const initialCrew1 = crews[0] || 'Пілот 1 (Сокіл)';
  const initialCrew2 = crews[1] || 'Пілот 2 (Беркут)';
  const defaultMunition1 = munitions[1] || munitions[0] || 'фпв опто';
  const defaultMunition2 = munitions[9] || munitions[0] || 'скид мавік';
  const stamp = formatDateTimeUa(new Date());

  return {
    rows: [
      {
        id: 'row-1',
        brigade: initialBrigade1,
        crew: initialCrew1,
        declaredSorties: 0,
        declaredAmmo: 0,
        dispatchedSorties: 0,
        dispatchedAmmo: 0,
        completedSorties: 0,
        completedHits: 0,
        missedHits: 0,
        munition: defaultMunition1,
        outcome: 'Ціль уражено',
        sector: mission.coordinates,
        notes: '',
        sortieTime: stamp,
      },
      {
        id: 'row-2',
        brigade: initialBrigade2,
        crew: initialCrew2,
        declaredSorties: 0,
        declaredAmmo: 0,
        dispatchedSorties: 0,
        dispatchedAmmo: 0,
        completedSorties: 0,
        completedHits: 0,
        missedHits: 0,
        munition: defaultMunition2,
        outcome: 'Виліт триває',
        sector: mission.coordinates,
        notes: '',
        sortieTime: stamp,
      },
    ],
    activeRowId: 'row-1',
  };
}

function serializeOperationalRows(rows: CrewOperationRow[]): string {
  return JSON.stringify(sanitizeOperationalRows(rows));
}

function stripLegacyDeclared(raw: Record<string, unknown>): SortieRecord {
  const copy = { ...raw };
  delete copy.declaredSorties;
  delete copy.declaredAmmo;
  return copy as unknown as SortieRecord;
}

function loadInitialSorties(mission: MissionConfig): SortieRecord[] {
  try {
    const v2 = localStorage.getItem(STORAGE_KEYS.sorties);
    if (v2) {
      const parsed = JSON.parse(v2) as Record<string, unknown>[];
      if (Array.isArray(parsed)) return parsed.map(stripLegacyDeclared);
    }
    const v1 = localStorage.getItem('csc_sorties_v1');
    if (v1) {
      const parsed = JSON.parse(v1) as Record<string, unknown>[];
      if (Array.isArray(parsed)) {
        return parsed.map((raw) => {
          const s = stripLegacyDeclared(raw);
          return {
            ...s,
            missionId: s.missionId || mission.id,
            missionName: s.missionName || mission.name,
            sector:
              !s.sector || s.sector.startsWith('Квадрат')
                ? mission.coordinates
                : s.sector,
          };
        });
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return createInitialSorties(mission);
}

export default function App() {
  const [now, setNow] = useState<Date>(() => new Date());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('command');
  const [railExpanded, setRailExpanded] = useState(false);
  const [dutyOfficer, setDutyOfficer] = useState<string>(() =>
    readJsonStorage(STORAGE_KEYS.officer, 'капітан Коваленко')
  );
  const [editingOfficer, setEditingOfficer] = useState(false);

  // Static Collective Strike Mission State
  const [mission, setMission] = useState<MissionConfig>(() =>
    readJsonStorage(STORAGE_KEYS.mission, DEFAULT_MISSION)
  );

  // Core Domain State
  const [brigades, setBrigades] = useState<string[]>(() =>
    readJsonStorage(STORAGE_KEYS.brigades, DEFAULT_BRIGADES)
  );
  const [crews, setCrews] = useState<string[]>(() =>
    readJsonStorage(STORAGE_KEYS.crews, DEFAULT_CREWS)
  );
  const [munitions, setMunitions] = useState<string[]>(() =>
    readJsonStorage(STORAGE_KEYS.munitions, DEFAULT_MUNITIONS)
  );
  const [channels, setChannels] = useState<ChannelStatus[]>(() =>
    readJsonStorage(STORAGE_KEYS.channels, DEFAULT_CHANNELS)
  );
  const [sorties, setSorties] = useState<SortieRecord[]>(() =>
    loadInitialSorties(readJsonStorage(STORAGE_KEYS.mission, DEFAULT_MISSION))
  );
  const [events, setEvents] = useState<EventLogEntry[]>(() =>
    readJsonStorage(
      STORAGE_KEYS.events,
      createInitialEvents(readJsonStorage(STORAGE_KEYS.mission, DEFAULT_MISSION))
    )
  );
  const [lastExcelImportAt, setLastExcelImportAt] = useState<string | null>(() =>
    readJsonStorage(STORAGE_KEYS.lastExcel, null)
  );
  const [localChevron, setLocalChevron] = useState<string | null>(() =>
    readJsonStorage<string | null>(STORAGE_KEYS.chevron, null)
  );
  const [localUnitProfile, setLocalUnitProfile] = useState<{
    name: string;
    code: string;
    description: string;
  }>(() =>
    readJsonStorage(STORAGE_KEYS.localUnitProfile, {
      name: 'Координаційний центр',
      code: 'LOCAL',
      description: '',
    })
  );
  const [workspaceModalTab, setWorkspaceModalTab] = useState<WorkspaceModalTab>('spaces');
  const [adminEditSortieId, setAdminEditSortieId] = useState<string | null>(null);
  const [columnLocksResetVersion, setColumnLocksResetVersion] = useState(0);
  const [inactiveMissionPulseKey, setInactiveMissionPulseKey] = useState(0);
  const [homeRegistryCollapsed, setHomeRegistryCollapsed] = useState<boolean>(() =>
    readJsonStorage<boolean>(STORAGE_KEYS.homeRegistryCollapsed, false)
  );

  // Active Operational Draft (each row links Brigade + Munition + Declared + Dispatched + Hits + Missed)
  const [draft, setDraft] = useState<SortieDraft>(() =>
    loadInitialDraft(
      readJsonStorage(STORAGE_KEYS.mission, DEFAULT_MISSION),
      readJsonStorage(STORAGE_KEYS.brigades, DEFAULT_BRIGADES),
      readJsonStorage(STORAGE_KEYS.crews, DEFAULT_CREWS),
      readJsonStorage(STORAGE_KEYS.munitions, DEFAULT_MUNITIONS)
    )
  );

  // Google Auth (Firebase/Firestore) & Optional Google Sheets Workspace Token (token NEVER in localStorage)
  const [user, setUser] = useState<User | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [spreadsheets, setSpreadsheets] = useState<GoogleSheetFile[]>([]);
  const [sheetConfig, setSheetConfig] = useState<{
    spreadsheetId: string | null;
    spreadsheetName: string | null;
    tabName: string;
    autoSync: boolean;
  }>(() =>
    readJsonStorage(STORAGE_KEYS.sheetMeta, {
      spreadsheetId: null,
      spreadsheetName: null,
      tabName: '',
      autoSync: true,
    })
  );
  const [sheetTabs, setSheetTabs] = useState<string[]>([]);
  const [isGoogleBusy, setIsGoogleBusy] = useState(false);
  const [googleStatusMsg, setGoogleStatusMsg] = useState<string | null>(null);
  const [googleErrorMsg, setGoogleErrorMsg] = useState<string | null>(null);

  // Firestore Multi-Tenant Workspace State
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<EmailInviteRecord[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() => {
    const saved = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    return saved && saved !== 'LOCAL' ? saved : null;
  });
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceDocument | null>(null);
  const [wsLoaded, setWsLoaded] = useState(false);
  const [sortiesLoaded, setSortiesLoaded] = useState(false);
  const [syncMeta, setSyncMeta] = useState<SyncMeta>({ fromCache: false, hasPendingWrites: false });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showWorkspaceModal, setShowWorkspaceModal] = useState(false);
  const [showMigrationModal, setShowMigrationModal] = useState(false);
  const restoredWsForUidRef = useRef<string | null>(null);
  const promptedMigrationRef = useRef<Set<string>>(new Set());

  const activeMembership = useMemo(
    () => memberships.find((m) => m.workspaceId === activeWorkspaceId) || null,
    [memberships, activeWorkspaceId]
  );
  const hasActiveMembership = Boolean(activeMembership);
  const activeRole: WorkspaceRole | null = activeMembership?.role || null;
  const isCloudMode = Boolean(user && activeWorkspaceId && activeMembership);
  const isViewerReadOnly = Boolean(isCloudMode && activeRole === 'viewer');
  const isOperatorRole = Boolean(isCloudMode && activeRole === 'operator');
  const isAdminOrLocal = !isCloudMode || activeRole === 'admin';

  const draftRef = useRef<SortieDraft>(draft);
  draftRef.current = draft;
  const opRowsPushTimerRef = useRef<number | null>(null);
  const inFlightOpRowsCountRef = useRef(0);
  const lastPushedOpRowsJsonRef = useRef<string | null>(null);
  const latestRemoteOpRowsRef = useRef<CrewOperationRow[] | null>(null);

  // Client-local independent mission selection (per workspace), plus local scratch drafts
  const selectedMissionStorageKey = `${SELECTED_MISSION_PREFIX}${activeWorkspaceId || 'LOCAL'}`;
  const [selectedMissionId, setSelectedMissionIdState] = useState<string | null>(() => {
    try {
      const ws = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
      const key = `${SELECTED_MISSION_PREFIX}${ws && ws !== 'LOCAL' ? ws : 'LOCAL'}`;
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  });
  const [secondaryDraftsByMissionId, setSecondaryDraftsByMissionId] = useState<
    Record<string, SortieDraft>
  >({});
  const [newMissionOpDraft, setNewMissionOpDraft] = useState<SortieDraft | null>(null);

  const setSelectedMissionId = useCallback(
    (nextId: string | null) => {
      setSelectedMissionIdState(nextId);
      try {
        if (nextId) {
          localStorage.setItem(selectedMissionStorageKey, nextId);
        } else {
          localStorage.removeItem(selectedMissionStorageKey);
        }
      } catch {
        // ignore storage quota errors
      }
    },
    [selectedMissionStorageKey]
  );

  // Sync selectedMissionId when switching workspaces
  useEffect(() => {
    try {
      const saved = localStorage.getItem(selectedMissionStorageKey);
      setSelectedMissionIdState(saved);
    } catch {
      setSelectedMissionIdState(null);
    }
    setSecondaryDraftsByMissionId({});
    setNewMissionOpDraft(null);
  }, [selectedMissionStorageKey]);

  const clearPendingOpRowsSync = useCallback(() => {
    if (opRowsPushTimerRef.current !== null) {
      window.clearTimeout(opRowsPushTimerRef.current);
      opRowsPushTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearPendingOpRowsSync(), [clearPendingOpRowsSync]);

  // Snapshot of localStorage data preserved for safe one-time migration
  const readLocalBackupSnapshot = useCallback((): LocalMigrationSnapshot => {
    const localMission = readJsonStorage<MissionConfig>(STORAGE_KEYS.mission, DEFAULT_MISSION);
    const localSortiesRaw = readJsonStorage<Record<string, unknown>[]>(STORAGE_KEYS.sorties, []);
    const localSorties = Array.isArray(localSortiesRaw)
      ? localSortiesRaw.map(stripLegacyDeclared)
      : [];
    const localEvents = readJsonStorage<EventLogEntry[]>(STORAGE_KEYS.events, []);
    const localBrigades = readJsonStorage<string[]>(STORAGE_KEYS.brigades, DEFAULT_BRIGADES);
    const localCrews = readJsonStorage<string[]>(STORAGE_KEYS.crews, DEFAULT_CREWS);
    const localMunitions = readJsonStorage<string[]>(STORAGE_KEYS.munitions, DEFAULT_MUNITIONS);
    const localChannels = readJsonStorage<ChannelStatus[]>(STORAGE_KEYS.channels, DEFAULT_CHANNELS);
    const localOfficer = readJsonStorage<string>(STORAGE_KEYS.officer, 'Оператор');
    return {
      mission: localMission,
      sorties: localSorties,
      events: Array.isArray(localEvents) ? localEvents : [],
      brigades: Array.isArray(localBrigades) ? localBrigades : DEFAULT_BRIGADES,
      crews: Array.isArray(localCrews) ? localCrews : DEFAULT_CREWS,
      munitions: Array.isArray(localMunitions) ? localMunitions : DEFAULT_MUNITIONS,
      channels: Array.isArray(localChannels) ? localChannels : DEFAULT_CHANNELS,
      dutyOfficer: typeof localOfficer === 'string' ? localOfficer : 'Оператор',
    };
  }, []);

  // Modals
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [showInstallerModal, setShowInstallerModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [bannerToast, setBannerToast] = useState<{
    text: string;
    kind: 'info' | 'success' | 'error';
  } | null>(null);

  const reportFirestoreError = useCallback((err: unknown) => {
    setBannerToast({ text: formatFirestoreErrorForUser(err), kind: 'error' });
  }, []);

  const requireWriteAccess = useCallback(
    (adminOnly = false): boolean => {
      if (!isCloudMode) return true;
      if (adminOnly && activeRole !== 'admin') {
        setBannerToast({
          text: 'Ця дія доступна лише адміністратору підрозділу.',
          kind: 'error',
        });
        return false;
      }
      if (activeRole === 'viewer') {
        setBannerToast({
          text: 'Режим «Спостерігач»: редагування та додавання записів заборонено.',
          kind: 'info',
        });
        return false;
      }
      return true;
    },
    [isCloudMode, activeRole]
  );

  // Desktop / Auto-Update / PWA state
  const [appVersion, setAppVersion] = useState(RELEASE_VERSION);
  const [updateFeedUrl, setUpdateFeedUrl] = useState<string>(() => {
    const saved = readJsonStorage<string>(STORAGE_KEYS.updateUrl, '');
    if (isUsableUpdateFeedUrl(saved) && !saved.includes('.run.app')) {
      return saved.trim();
    }
    if (isUsableUpdateFeedUrl(DEFAULT_UPDATE_FEED_URL)) {
      return DEFAULT_UPDATE_FEED_URL.trim();
    }
    if (isUsableUpdateFeedUrl(saved)) {
      return saved.trim();
    }
    if (
      !window.desktopAPI?.isDesktop &&
      window.location.origin &&
      window.location.origin !== 'null'
    ) {
      const originFeed = `${window.location.origin}/updates/`;
      if (isUsableUpdateFeedUrl(originFeed)) return originFeed;
    }
    return '';
  });
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusPayload>({
    state: 'idle',
    message: 'Готово до перевірки оновлень.',
  });
  const [deferredPwaPrompt, setDeferredPwaPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  // Live clock
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Online / Offline network status listener & startup Firestore connectivity test
  useEffect(() => {
    void testFirestoreConnection();
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Persist operational state locally ONLY in autonomous local mode (preserves local backup when in Firestore)
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.mission, JSON.stringify(mission));
  }, [mission, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.sorties, JSON.stringify(sorties));
  }, [sorties, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.events, JSON.stringify(events));
  }, [events, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.draft, JSON.stringify(draft));
  }, [draft, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.brigades, JSON.stringify(brigades));
  }, [brigades, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.crews, JSON.stringify(crews));
  }, [crews, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.munitions, JSON.stringify(munitions));
  }, [munitions, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.channels, JSON.stringify(channels));
  }, [channels, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.officer, JSON.stringify(dutyOfficer));
  }, [dutyOfficer, isCloudMode]);
  useEffect(() => {
    if (isCloudMode) return;
    localStorage.setItem(STORAGE_KEYS.sheetMeta, JSON.stringify(sheetConfig));
  }, [sheetConfig, isCloudMode]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.updateUrl, JSON.stringify(updateFeedUrl));
  }, [updateFeedUrl]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.lastExcel, JSON.stringify(lastExcelImportAt));
  }, [lastExcelImportAt]);
  useEffect(() => {
    try {
      if (localChevron) {
        localStorage.setItem(STORAGE_KEYS.chevron, JSON.stringify(localChevron));
      } else {
        localStorage.removeItem(STORAGE_KEYS.chevron);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [localChevron]);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.localUnitProfile, JSON.stringify(localUnitProfile));
    } catch {
      // Ignore storage quota errors
    }
  }, [localUnitProfile]);
  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.homeRegistryCollapsed,
      JSON.stringify(homeRegistryCollapsed)
    );
  }, [homeRegistryCollapsed]);

  // Helper to sync workspace-level operational dictionaries/settings to Firestore
  const pushWorkspacePatch = useCallback(
    (patch: Parameters<typeof updateWorkspaceFields>[1]) => {
      if (!isCloudMode || !activeWorkspaceId || activeRole === 'viewer') return;
      updateWorkspaceFields(activeWorkspaceId, patch).catch(reportFirestoreError);
    },
    [isCloudMode, activeWorkspaceId, activeRole, reportFirestoreError]
  );

  const flushOperationalRowsToCloud = useCallback(
    (rows: CrewOperationRow[], workspaceId: string) => {
      const sanitized = sanitizeOperationalRows(rows);
      lastPushedOpRowsJsonRef.current = JSON.stringify(sanitized);
      inFlightOpRowsCountRef.current += 1;
      updateWorkspaceFields(workspaceId, { operationalRows: sanitized })
        .catch(reportFirestoreError)
        .finally(() => {
          inFlightOpRowsCountRef.current = Math.max(0, inFlightOpRowsCountRef.current - 1);
          if (
            inFlightOpRowsCountRef.current === 0 &&
            opRowsPushTimerRef.current === null &&
            latestRemoteOpRowsRef.current &&
            latestRemoteOpRowsRef.current.length > 0
          ) {
            const remoteRows = latestRemoteOpRowsRef.current;
            if (
              serializeOperationalRows(remoteRows) !==
              serializeOperationalRows(draftRef.current.rows)
            ) {
              setDraft((prev) => {
                const hasActive = remoteRows.some((r) => r.id === prev.activeRowId);
                const syncedDraft: SortieDraft = {
                  rows: remoteRows,
                  activeRowId: hasActive ? prev.activeRowId : remoteRows[0].id,
                };
                draftRef.current = syncedDraft;
                return syncedDraft;
              });
            }
          }
        });
    },
    [reportFirestoreError]
  );

  const scheduleOperationalRowsSync = useCallback(
    (rows: CrewOperationRow[], immediate = false) => {
      if (!isCloudMode || !activeWorkspaceId || activeRole === 'viewer') return;
      clearPendingOpRowsSync();
      if (immediate) {
        flushOperationalRowsToCloud(rows, activeWorkspaceId);
        return;
      }
      opRowsPushTimerRef.current = window.setTimeout(() => {
        opRowsPushTimerRef.current = null;
        flushOperationalRowsToCloud(rows, activeWorkspaceId);
      }, 140);
    },
    [
      isCloudMode,
      activeWorkspaceId,
      activeRole,
      clearPendingOpRowsSync,
      flushOperationalRowsToCloud,
    ]
  );

  // Subscribe to user memberships & incoming email invites when authenticated
  const userUid = user?.uid || null;
  const userEmail = user?.email || null;
  useEffect(() => {
    if (!user || !userUid) {
      setMemberships([]);
      setIncomingInvites([]);
      setActiveWorkspace(null);
      restoredWsForUidRef.current = null;
      return;
    }
    upsertUserProfile(user).catch(() => {});

    const unsubMemberships = subscribeUserMemberships(
      userUid,
      (items) => {
        setMemberships(items);
        if (restoredWsForUidRef.current !== userUid) {
          restoredWsForUidRef.current = userUid;
          const explicitLocal = localStorage.getItem(ACTIVE_WORKSPACE_KEY) === 'LOCAL';
          if (explicitLocal) return;
          const storedId = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
          if (storedId && items.some((m) => m.workspaceId === storedId)) {
            setActiveWorkspaceId(storedId);
            return;
          }
          getUserLastWorkspaceId(userUid)
            .then((lastId) => {
              if (lastId && items.some((m) => m.workspaceId === lastId)) {
                setActiveWorkspaceId(lastId);
                localStorage.setItem(ACTIVE_WORKSPACE_KEY, lastId);
              } else if (items.length > 0 && !storedId) {
                setActiveWorkspaceId(items[0].workspaceId);
                localStorage.setItem(ACTIVE_WORKSPACE_KEY, items[0].workspaceId);
              }
            })
            .catch(() => {});
        }
      },
      reportFirestoreError
    );

    const unsubInvites = userEmail
      ? subscribeIncomingEmailInvites(userEmail, setIncomingInvites)
      : () => {};

    return () => {
      unsubMemberships();
      unsubInvites();
    };
  }, [user, userUid, userEmail, reportFirestoreError]);

  // Subscribe to active Firestore workspace, sorties, and events (with IndexedDB offline cache)
  useEffect(() => {
    clearPendingOpRowsSync();
    inFlightOpRowsCountRef.current = 0;
    lastPushedOpRowsJsonRef.current = null;
    latestRemoteOpRowsRef.current = null;

    if (!userUid || !activeWorkspaceId || !hasActiveMembership) {
      setActiveWorkspace(null);
      setWsLoaded(false);
      setSortiesLoaded(false);
      setSyncMeta({ fromCache: false, hasPendingWrites: false });
      return;
    }

    setWsLoaded(false);
    setSortiesLoaded(false);

    const unsubWs = subscribeWorkspace(
      activeWorkspaceId,
      (ws, meta) => {
        setActiveWorkspace(ws);
        setSyncMeta((prev) => ({
          fromCache: meta.fromCache,
          hasPendingWrites: meta.hasPendingWrites || prev.hasPendingWrites,
        }));
        setWsLoaded(true);
        if (!ws) return;
        if (ws.mission) setMission(ws.mission);
        if (ws.brigades) setBrigades(ws.brigades.length > 0 ? ws.brigades : DEFAULT_BRIGADES);
        if (ws.crews) setCrews(ws.crews);
        if (ws.munitions) setMunitions(ws.munitions.length > 0 ? ws.munitions : DEFAULT_MUNITIONS);
        if (ws.channels) setChannels(ws.channels.length > 0 ? ws.channels : DEFAULT_CHANNELS);
        if (ws.dutyOfficer) setDutyOfficer(ws.dutyOfficer);
        if (ws.sheetConfig) {
          setSheetConfig({
            spreadsheetId: ws.sheetConfig.spreadsheetId || null,
            spreadsheetName: ws.sheetConfig.spreadsheetName || null,
            tabName: ws.sheetConfig.sheetTab || '',
            autoSync: Boolean(ws.sheetConfig.autoSync),
          });
        }
        if (
          !meta.hasPendingWrites &&
          Array.isArray(ws.operationalRows) &&
          ws.operationalRows.length > 0
        ) {
          const remoteRows = ws.operationalRows;
          latestRemoteOpRowsRef.current = remoteRows;
          const incomingJson = serializeOperationalRows(remoteRows);
          if (incomingJson === lastPushedOpRowsJsonRef.current) {
            lastPushedOpRowsJsonRef.current = null;
          }
          if (
            opRowsPushTimerRef.current === null &&
            inFlightOpRowsCountRef.current === 0 &&
            incomingJson !== serializeOperationalRows(draftRef.current.rows)
          ) {
            setDraft((prev) => {
              const hasActive = remoteRows.some((r) => r.id === prev.activeRowId);
              const syncedDraft: SortieDraft = {
                rows: remoteRows,
                activeRowId: hasActive ? prev.activeRowId : remoteRows[0].id,
              };
              draftRef.current = syncedDraft;
              return syncedDraft;
            });
          }
        }
      },
      reportFirestoreError
    );

    const unsubSorties = subscribeSorties(
      activeWorkspaceId,
      DEFAULT_FIRESTORE_LIMIT,
      (rows, meta) => {
        setSorties(rows);
        setSyncMeta(meta);
        setSortiesLoaded(true);
      },
      reportFirestoreError
    );

    const unsubEvents = subscribeEvents(
      activeWorkspaceId,
      DEFAULT_FIRESTORE_LIMIT,
      (rows) => {
        setEvents(rows);
      },
      reportFirestoreError
    );

    return () => {
      unsubWs();
      unsubSorties();
      unsubEvents();
    };
  }, [userUid, activeWorkspaceId, hasActiveMembership, clearPendingOpRowsSync, reportFirestoreError]);

  // Compute local backup diff for one-time migration prompt
  const localBackupSnapshot = useMemo(
    () => (isCloudMode ? readLocalBackupSnapshot() : null),
    [isCloudMode, activeWorkspaceId, showMigrationModal, showWorkspaceModal, readLocalBackupSnapshot]
  );

  const existingSortieIdSet = useMemo(
    () => new Set(sorties.map((s) => sanitizeDocId(s.id, 'SRT'))),
    [sorties]
  );
  const existingEventIdSet = useMemo(
    () => new Set(events.map((e) => sanitizeDocId(e.id, 'EV'))),
    [events]
  );

  const newLocalSortiesCount = useMemo(() => {
    if (!localBackupSnapshot) return 0;
    return localBackupSnapshot.sorties.filter(
      (s) => !existingSortieIdSet.has(sanitizeDocId(s.id, 'SRT'))
    ).length;
  }, [localBackupSnapshot, existingSortieIdSet]);

  const newLocalEventsCount = useMemo(() => {
    if (!localBackupSnapshot) return 0;
    return localBackupSnapshot.events.filter(
      (e) => !existingEventIdSet.has(sanitizeDocId(e.id, 'EV'))
    ).length;
  }, [localBackupSnapshot, existingEventIdSet]);

  // Offer one-time migration automatically for workspace admins when connecting for the first time
  useEffect(() => {
    if (!isCloudMode || !activeWorkspaceId || !wsLoaded || !sortiesLoaded) return;
    if (activeRole !== 'admin') return;
    if (promptedMigrationRef.current.has(activeWorkspaceId)) return;
    if (localStorage.getItem(`${MIGRATED_PREFIX}${activeWorkspaceId}`) === '1') return;
    if (newLocalSortiesCount === 0 && newLocalEventsCount === 0) return;

    promptedMigrationRef.current.add(activeWorkspaceId);
    setShowMigrationModal(true);
  }, [
    isCloudMode,
    activeWorkspaceId,
    wsLoaded,
    sortiesLoaded,
    activeRole,
    newLocalSortiesCount,
    newLocalEventsCount,
  ]);

  const handleSelectWorkspace = useCallback(
    (nextId: string | null) => {
      clearPendingOpRowsSync();
      inFlightOpRowsCountRef.current = 0;
      lastPushedOpRowsJsonRef.current = null;
      latestRemoteOpRowsRef.current = null;

      if (nextId === null) {
        localStorage.setItem(ACTIVE_WORKSPACE_KEY, 'LOCAL');
        setActiveWorkspaceId(null);
        // Restore autonomous local data from localStorage backup
        const snap = readLocalBackupSnapshot();
        setMission(snap.mission);
        setSorties(snap.sorties);
        setEvents(snap.events);
        setBrigades(snap.brigades);
        setCrews(snap.crews);
        setMunitions(snap.munitions);
        setChannels(snap.channels);
        setDutyOfficer(snap.dutyOfficer);
        const localDraft = loadInitialDraft(snap.mission, snap.brigades, snap.crews, snap.munitions);
        setDraft(localDraft);
        draftRef.current = localDraft;
        setSheetConfig(
          readJsonStorage(STORAGE_KEYS.sheetMeta, {
            spreadsheetId: null,
            spreadsheetName: null,
            tabName: '',
            autoSync: true,
          })
        );
        return;
      }
      localStorage.setItem(ACTIVE_WORKSPACE_KEY, nextId);
      setActiveWorkspaceId(nextId);
      if (user) {
        upsertUserProfile(user, nextId).catch(() => {});
      }
    },
    [user, readLocalBackupSnapshot, clearPendingOpRowsSync]
  );

  const handleCreateWorkspace = async (name: string, code: string, description: string) => {
    if (!user) throw new Error('Спершу увійдіть через Google.');
    const wsId = await createWorkspace(user, {
      name,
      code,
      description,
      initialMission: DEFAULT_MISSION,
      initialBrigades: DEFAULT_BRIGADES,
      initialCrews: DEFAULT_CREWS,
      initialMunitions: DEFAULT_MUNITIONS,
      initialChannels: DEFAULT_CHANNELS,
      dutyOfficer: user.displayName || dutyOfficer || 'Оператор',
    });
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, wsId);
    setActiveWorkspaceId(wsId);
  };

  const handleAcceptInvite = async (invite: EmailInviteRecord) => {
    if (!user) throw new Error('Спершу увійдіть через Google.');
    const wsId = await acceptEmailInvite(user, invite);
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, wsId);
    setActiveWorkspaceId(wsId);
  };

  const handleRedeemCode = async (code: string) => {
    if (!user) throw new Error('Спершу увійдіть через Google.');
    const res = await redeemInviteCode(user, code);
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, res.workspaceId);
    setActiveWorkspaceId(res.workspaceId);
  };

  const handleConfirmLocalMigration = async (
    includeMissionAndDictionaries: boolean,
    onProgress: (done: number, total: number) => void
  ) => {
    if (!requireWriteAccess(true)) {
      throw new Error('Перенесення локальної бази доступне лише адміністратору підрозділу.');
    }
    if (!user || !activeWorkspaceId || !localBackupSnapshot) {
      throw new Error('Немає активного простору для перенесення.');
    }
    const res = await migrateLocalDataToWorkspace(
      activeWorkspaceId,
      user.uid,
      localBackupSnapshot,
      existingSortieIdSet,
      existingEventIdSet,
      { includeMissionAndDictionaries },
      onProgress
    );
    localStorage.setItem(`${MIGRATED_PREFIX}${activeWorkspaceId}`, '1');
    setBannerToast({
      text: `Перенесено у Firestore: ${res.importedSorties} вильотів і ${res.importedEvents} подій`,
      kind: 'success',
    });
    return res;
  };

  const handleSkipLocalMigration = () => {
    if (activeWorkspaceId) {
      localStorage.setItem(`${MIGRATED_PREFIX}${activeWorkspaceId}`, '1');
    }
    setShowMigrationModal(false);
  };

  // Toast auto-dismiss
  useEffect(() => {
    if (!bannerToast) return;
    const t = window.setTimeout(() => setBannerToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [bannerToast]);

  // Reconstruct all unit missions from sorties & events (+ live workspace root state)
  const reconstructedMissions = useMemo(
    () =>
      buildReconstructedMissions({
        sorties,
        events,
        workspaceMission: mission,
        workspaceOperationalRows: draft.rows,
        brigades,
      }),
    [sorties, events, mission, draft.rows, brigades]
  );

  const isCreatingNewMission = Boolean(
    isAdminOrLocal && selectedMissionId === NEW_MISSION_SENTINEL
  );

  const selectedMissionProfile = useMemo(() => {
    if (isCreatingNewMission) return null;
    const normSel = normalizeMissionId(selectedMissionId);
    if (normSel) {
      const found = reconstructedMissions.find(
        (m) => normalizeMissionId(m.id) === normSel
      );
      if (found) return found;
    }
    const normWs = normalizeMissionId(mission.id);
    if (normWs) {
      const wsProfile = reconstructedMissions.find(
        (m) => normalizeMissionId(m.id) === normWs
      );
      if (wsProfile) return wsProfile;
    }
    return null;
  }, [isCreatingNewMission, selectedMissionId, reconstructedMissions, mission.id]);

  const isWorkspacePrimarySelected = Boolean(
    !isCreatingNewMission &&
      (selectedMissionProfile
        ? selectedMissionProfile.isWorkspacePrimary
        : true)
  );

  const effectiveMission = useMemo<MissionConfig>(() => {
    if (isCreatingNewMission) {
      return {
        id: '',
        name: '',
        coordinates: '',
        inSector: '',
        locked: false,
        targetStatus: 'Активна',
      };
    }
    if (selectedMissionProfile && !selectedMissionProfile.isWorkspacePrimary) {
      return {
        id: selectedMissionProfile.id,
        name: selectedMissionProfile.name,
        coordinates: selectedMissionProfile.coordinates,
        inSector: selectedMissionProfile.inSector,
        locked: selectedMissionProfile.locked,
        targetStatus: selectedMissionProfile.targetStatus,
        activatedAt: selectedMissionProfile.activatedAt,
        completedAt: selectedMissionProfile.completedAt,
      };
    }
    if (selectedMissionProfile && selectedMissionProfile.isWorkspacePrimary) {
      return {
        ...mission,
        inSector:
          typeof mission.inSector === 'string' && mission.inSector.trim()
            ? mission.inSector
            : selectedMissionProfile.inSector || '',
      };
    }
    return mission;
  }, [isCreatingNewMission, selectedMissionProfile, mission]);

  const makeBlankNewMissionDraft = useCallback(
    (coords = ''): SortieDraft => {
      const id = `row-new-${Date.now()}`;
      return {
        rows: [
          {
            id,
            brigade: brigades[0] || DEFAULT_BRIGADES[0],
            crew: '',
            declaredSorties: 0,
            declaredAmmo: 0,
            dispatchedSorties: 0,
            dispatchedAmmo: 0,
            completedSorties: 0,
            completedHits: 0,
            missedHits: 0,
            munition: '',
            outcome: 'Ціль уражено',
            sector: coords,
            notes: '',
            sortieTime: formatDateTimeUa(new Date()),
          },
        ],
        activeRowId: id,
      };
    },
    [brigades]
  );

  const effectiveDraft = useMemo<SortieDraft>(() => {
    if (isCreatingNewMission) {
      return newMissionOpDraft || makeBlankNewMissionDraft('');
    }
    if (!selectedMissionProfile || selectedMissionProfile.isWorkspacePrimary) {
      return draft;
    }
    const idKey = normalizeMissionId(selectedMissionProfile.id);
    const localOverride = secondaryDraftsByMissionId[idKey];
    if (!localOverride) {
      return {
        rows: selectedMissionProfile.rows,
        activeRowId: selectedMissionProfile.rows[0]?.id || '',
      };
    }
    // Keep any newly synced rows from teammates' sorties/events visible inside localOverride
    const mergedRows = [...localOverride.rows];
    const seenKeys = new Set(
      mergedRows.map((r) => `${r.brigade.trim()}__${r.munition.trim()}`)
    );
    for (const recRow of selectedMissionProfile.rows) {
      const key = `${recRow.brigade.trim()}__${recRow.munition.trim()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        mergedRows.push(recRow);
      }
    }
    const order: string[] = [];
    for (const r of mergedRows) {
      if (!order.includes(r.brigade)) order.push(r.brigade);
    }
    mergedRows.sort((a, b) => order.indexOf(a.brigade) - order.indexOf(b.brigade));
    const hasActive = mergedRows.some((r) => r.id === localOverride.activeRowId);
    return {
      rows: mergedRows,
      activeRowId: hasActive ? localOverride.activeRowId : mergedRows[0]?.id || '',
    };
  }, [
    isCreatingNewMission,
    newMissionOpDraft,
    makeBlankNewMissionDraft,
    selectedMissionProfile,
    draft,
    secondaryDraftsByMissionId,
  ]);

  const effectiveDraftRef = useRef<SortieDraft>(effectiveDraft);
  effectiveDraftRef.current = effectiveDraft;

  const hasOperationalUnsavedChanges = useMemo(() => {
    if (hasPendingOperationalInputs(effectiveDraft.rows)) return true;
    if (isCreatingNewMission) {
      const rows = effectiveDraft.rows;
      return (
        rows.length > 1 ||
        rows.some((r) => Boolean(r.munition || r.crew.trim() || r.notes.trim()))
      );
    }
    if (selectedMissionProfile && !selectedMissionProfile.isWorkspacePrimary) {
      const idKey = normalizeMissionId(selectedMissionProfile.id);
      const localOverride = secondaryDraftsByMissionId[idKey];
      if (!localOverride) return false;
      return (
        serializeOperationalRows(localOverride.rows) !==
        serializeOperationalRows(selectedMissionProfile.rows)
      );
    }
    return false;
  }, [
    effectiveDraft,
    isCreatingNewMission,
    selectedMissionProfile,
    secondaryDraftsByMissionId,
  ]);

  // Helper to append Event Log entry with exact entry timestamp & active mission coordinates
  const appendEvent = useCallback(
    (
      category: EventCategory,
      title: string,
      details: string,
      severity: EventLogEntry['severity'] = 'normal',
      brigade?: string,
      crew?: string,
      munition?: string,
      missionOverride?: MissionConfig
    ) => {
      const dt = new Date();
      const activeMission = missionOverride || effectiveMission;
      const entry: EventLogEntry = {
        id: `EVT-${dt.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: dt.toISOString(),
        timeFormatted: formatTimeUa(dt),
        dateFormatted: formatDateUa(dt),
        category,
        title,
        details,
        brigade,
        crew,
        munition,
        missionId: activeMission.id,
        missionName: activeMission.name,
        coordinates: activeMission.coordinates,
        severity,
      };
      if (isCloudMode && activeWorkspaceId && userUid && activeRole !== 'viewer') {
        createEventDoc(activeWorkspaceId, userUid, entry).catch(reportFirestoreError);
      } else if (!isCloudMode) {
        setEvents((prev) => [entry, ...prev].slice(0, 500));
      }
    },
    [effectiveMission, isCloudMode, activeWorkspaceId, userUid, activeRole, reportFirestoreError]
  );

  const isMissionActive = useMemo(
    () => isMissionConfigActive(effectiveMission),
    [effectiveMission]
  );
  const currentTargetStatus = effectiveMission.targetStatus || 'Активна';
  const isMissionCompleted = currentTargetStatus !== 'Активна';
  const canCreateMission = isAdminOrLocal;
  const canCompleteMission = isAdminOrLocal;
  const canEditCompletedMission = isAdminOrLocal;
  const canEditActiveMission =
    isAdminOrLocal || (isOperatorRole && isMissionActive && !isMissionCompleted);

  const completedMissionIds = useMemo(() => {
    const set = new Set<string>();
    reconstructedMissions.forEach((m) => {
      if (m.isCompleted && m.id.trim()) {
        set.add(normalizeMissionId(m.id));
      }
    });
    return set;
  }, [reconstructedMissions]);

  const displayMission = useMemo<MissionConfig>(() => {
    if (!isViewerReadOnly) return effectiveMission;
    return {
      ...effectiveMission,
      coordinates: effectiveMission.coordinates
        ? maskMgrsCoordinates(effectiveMission.coordinates)
        : '',
    };
  }, [effectiveMission, isViewerReadOnly]);

  const displaySorties = useMemo<SortieRecord[]>(() => {
    if (!isViewerReadOnly) return sorties;
    return sorties.map((s) => ({
      ...s,
      sector: s.sector ? maskMgrsCoordinates(s.sector) : '',
      notes: s.notes ? maskCoordinatesInText(s.notes) : '',
      lastCorrectionNote: s.lastCorrectionNote
        ? maskCoordinatesInText(s.lastCorrectionNote)
        : undefined,
    }));
  }, [sorties, isViewerReadOnly]);

  const displayEvents = useMemo<EventLogEntry[]>(() => {
    if (!isViewerReadOnly) return events;
    return events.map((ev) => ({
      ...ev,
      coordinates: ev.coordinates ? maskMgrsCoordinates(ev.coordinates) : undefined,
      title: ev.title ? maskCoordinatesInText(ev.title) : ev.title,
      details: ev.details ? maskCoordinatesInText(ev.details) : ev.details,
    }));
  }, [events, isViewerReadOnly]);

  const displayDraft = useMemo<SortieDraft>(() => {
    if (!isViewerReadOnly) return effectiveDraft;
    return {
      ...effectiveDraft,
      rows: effectiveDraft.rows.map((r) => ({
        ...r,
        sector: r.sector ? maskMgrsCoordinates(r.sector) : '',
        notes: r.notes ? maskCoordinatesInText(r.notes) : '',
      })),
    };
  }, [effectiveDraft, isViewerReadOnly]);

  const triggerInactiveMissionWarning = useCallback(() => {
    setInactiveMissionPulseKey((k) => k + 1);
  }, []);

  const missionHistory = useMemo<MissionHistoryOption[]>(() => {
    return reconstructedMissions
      .filter((m) => Boolean(m.id.trim() || m.name.trim()))
      .map((m) => ({
        id: m.id,
        name: m.name,
        coordinates: isViewerReadOnly && m.coordinates ? maskMgrsCoordinates(m.coordinates) : m.coordinates,
        inSector: m.inSector || undefined,
        timestamp: m.lastActivityTs,
        isActive: m.isActive,
        targetStatus: m.targetStatus,
        brigadesCount: m.brigadesList.length,
        sortiesCount: m.sortiesCount,
      }));
  }, [reconstructedMissions, isViewerReadOnly]);

  const handleSelectMissionFromCatalog = useCallback(
    (missionId: string) => {
      const norm = normalizeMissionId(missionId);
      if (!norm) return;
      const target = reconstructedMissions.find((m) => normalizeMissionId(m.id) === norm);
      if (!target) return;
      // Clear any stale local secondary draft for the chosen mission so DB data hydrates fresh
      setSecondaryDraftsByMissionId((prev) => {
        if (!prev[norm]) return prev;
        const copy = { ...prev };
        delete copy[norm];
        return copy;
      });
      setNewMissionOpDraft(null);
      setSelectedMissionId(target.id);
      setColumnLocksResetVersion((v) => v + 1);
      setBannerToast({
        text: `Завантажено місію ${target.id}${target.name ? ` · ${target.name}` : ''} (${
          target.isActive ? 'активна' : target.targetStatus
        })`,
        kind: 'info',
      });
    },
    [reconstructedMissions, setSelectedMissionId]
  );

  const handleStartNewMission = useCallback(() => {
    if (!canCreateMission) {
      setBannerToast({
        text: 'Створення нової місії доступне лише адміністратору.',
        kind: 'error',
      });
      return;
    }
    setNewMissionOpDraft(makeBlankNewMissionDraft(''));
    setSelectedMissionId(NEW_MISSION_SENTINEL);
    setColumnLocksResetVersion((v) => v + 1);
  }, [canCreateMission, makeBlankNewMissionDraft, setSelectedMissionId]);

  const handleSaveMission = (
    nextMission: MissionConfig,
    saveOpts?: { isNewCreation?: boolean }
  ) => {
    if (!requireWriteAccess()) return;
    const prevIdUpper = normalizeMissionId(effectiveMission.id);
    const rawNextIdUpper = normalizeMissionId(nextMission.id);
    const nextIdUpper =
      canCreateMission && (isCreatingNewMission || !effectiveMission.locked)
        ? rawNextIdUpper
        : prevIdUpper;

    const isNewMission = Boolean(
      saveOpts?.isNewCreation ||
        isCreatingNewMission ||
        !effectiveMission.locked ||
        prevIdUpper !== nextIdUpper
    );

    if (!canCreateMission && (isNewMission || !isMissionActive)) {
      setBannerToast({
        text: isMissionCompleted
          ? 'Завершену місію може редагувати лише адміністратор.'
          : 'Створення нової місії доступне лише адміністратору.',
        kind: 'error',
      });
      return;
    }

    const sanitizedIncomingMission: MissionConfig = canCreateMission
      ? { ...nextMission, id: nextIdUpper || nextMission.id.trim().toUpperCase() }
      : { ...nextMission, id: effectiveMission.id };

    const hasPriorRecordsForId =
      nextIdUpper.length > 0 &&
      (sorties.some((s) => normalizeMissionId(s.missionId) === nextIdUpper) ||
        events.some((e) => normalizeMissionId(e.missionId) === nextIdUpper));

    const activatedAt = isNewMission
      ? hasPriorRecordsForId
        ? new Date().toISOString()
        : undefined
      : effectiveMission.activatedAt;

    // Preserve completion status when editing an already-completed mission's metadata
    const preservedStatus: TargetStatus = isNewMission
      ? 'Активна'
      : effectiveMission.targetStatus || 'Активна';
    const preservedCompletedAt =
      preservedStatus === 'Активна' ? undefined : effectiveMission.completedAt;

    const savedMission: MissionConfig = {
      ...sanitizedIncomingMission,
      locked: true,
      targetStatus: preservedStatus,
      ...(preservedCompletedAt ? { completedAt: preservedCompletedAt } : { completedAt: undefined }),
      ...(activatedAt ? { activatedAt } : { activatedAt: undefined }),
    };

    const currentRows = effectiveDraftRef.current.rows;
    const sanitizedNextRows = sanitizeOperationalRows(
      currentRows.map((r) => ({
        ...r,
        sector: savedMission.coordinates,
        ...(isNewMission
          ? {
              declaredSorties: 0,
              declaredAmmo: 0,
              dispatchedSorties: 0,
              dispatchedAmmo: 0,
              completedSorties: 0,
              completedHits: 0,
              missedHits: 0,
            }
          : {}),
      }))
    );
    const nextDraft: SortieDraft = {
      ...effectiveDraftRef.current,
      rows: sanitizedNextRows,
    };

    const updatesWorkspaceRoot = isNewMission || isWorkspacePrimarySelected;

    if (updatesWorkspaceRoot) {
      clearPendingOpRowsSync();
      setMission(savedMission);
      setDraft(nextDraft);
      draftRef.current = nextDraft;
      if (isCloudMode && activeWorkspaceId && userUid) {
        lastPushedOpRowsJsonRef.current = JSON.stringify(sanitizedNextRows);
        pushWorkspacePatch({ mission: savedMission, operationalRows: sanitizedNextRows });
      }
    }

    if (!isNewMission && !isCloudMode) {
      setSorties((prev) =>
        prev.map((s) =>
          normalizeMissionId(s.missionId) === nextIdUpper
            ? {
                ...s,
                missionName: savedMission.name,
                sector: savedMission.coordinates,
                inSector: savedMission.inSector || undefined,
                syncedToSheets: false,
              }
            : s
        )
      );
    }

    if (!isNewMission && !isWorkspacePrimarySelected && nextIdUpper) {
      setSecondaryDraftsByMissionId((prev) => ({
        ...prev,
        [nextIdUpper]: nextDraft,
      }));
    }

    setNewMissionOpDraft(null);
    setSelectedMissionId(savedMission.id);

    appendEvent(
      'система',
      `Зафіксовано місію ${savedMission.id}`,
      `${savedMission.name} · Координати: ${savedMission.coordinates} · В смузі: ${
        savedMission.inSector || 'не вказано'
      }`,
      'success',
      undefined,
      undefined,
      undefined,
      savedMission
    );
    setBannerToast({
      text: isNewMission
        ? `Нову місію ${savedMission.id} активовано · Показники скинуто на 0`
        : `Місію ${savedMission.id} (${savedMission.coordinates}) зафіксовано`,
      kind: 'success',
    });
  };

  const handleCompleteMission = (status: TargetStatus): boolean => {
    if (!requireWriteAccess(true)) return false;
    const targetMission = effectiveMission;
    if (!targetMission.id.trim()) return false;

    const completedAt = status === 'Активна' ? undefined : formatDateTimeUa(new Date());
    const nextMission: MissionConfig = {
      ...targetMission,
      locked: true,
      targetStatus: status,
      completedAt,
    };

    if (isWorkspacePrimarySelected) {
      setMission(nextMission);
      if (isCloudMode) {
        pushWorkspacePatch({ mission: nextMission });
      }
    }

    if (status === 'Активна') {
      appendEvent(
        'система',
        `Місію ${targetMission.id} відновлено в роботу`,
        `Статус цілі: Активна${
          targetMission.inSector ? ` · В смузі: ${targetMission.inSector}` : ''
        }`,
        'normal',
        undefined,
        undefined,
        undefined,
        nextMission
      );
      setBannerToast({
        text: `Місію ${targetMission.id} відновлено в активний режим`,
        kind: 'info',
      });
      return true;
    }

    const mappedOutcome =
      status === 'Ціль знищено' || status === 'Ціль пошкоджено' || status === 'Ціль подавлено'
        ? ('Ціль уражено' as const)
        : status === 'Місію скасовано'
        ? ('Зрив завдання' as const)
        : ('Повернення БпЛА' as const);

    const normalizedMissionId = normalizeMissionId(targetMission.id);
    if (isCloudMode && activeWorkspaceId && userUid) {
      const affected = sorties.filter(
        (s) =>
          normalizeMissionId(s.missionId) === normalizedMissionId &&
          (!targetMission.activatedAt ||
            (s.entryTimestamp || '') >= targetMission.activatedAt)
      );
      affected.forEach((s) => {
        updateSortieDoc(activeWorkspaceId, userUid, {
          ...s,
          outcome: mappedOutcome,
          syncedToSheets: false,
        }).catch(reportFirestoreError);
      });
    } else {
      setSorties((prev) =>
        prev.map((s) =>
          normalizeMissionId(s.missionId) === normalizedMissionId &&
          (!targetMission.activatedAt ||
            (s.entryTimestamp || '') >= targetMission.activatedAt)
            ? { ...s, outcome: mappedOutcome, syncedToSheets: false }
            : s
        )
      );
    }

    const severity =
      status === 'Ціль знищено'
        ? 'success'
        : status === 'Ціль не уражено' || status === 'Місію скасовано'
        ? 'warning'
        : 'normal';

    appendEvent(
      status === 'Ціль не уражено' ? 'не влучання' : 'влучання',
      `Місію ${targetMission.id} завершено: ${status}`,
      `${targetMission.name} · ${targetMission.coordinates}${
        targetMission.inSector ? ` · В смузі: ${targetMission.inSector}` : ''
      }`,
      severity,
      undefined,
      undefined,
      undefined,
      nextMission
    );
    setBannerToast({
      text: `Місію ${targetMission.id} завершено · Статус цілі: ${status}`,
      kind: status === 'Ціль не уражено' || status === 'Місію скасовано' ? 'info' : 'success',
    });
    return true;
  };

  const handleResetAfterStatus = (options: MissionResetOptions) => {
    if (!requireWriteAccess(true)) return;
    const clearedLabels: string[] = [];
    const anyMissionFieldCleared =
      options.clearId || options.clearName || options.clearCoords || options.clearInSector;

    if (options.clearId) clearedLabels.push('ID місії');
    if (options.clearName) clearedLabels.push('назву місії');
    if (options.clearCoords) clearedLabels.push('координати');
    if (options.clearInSector) clearedLabels.push('в смузі');
    if (options.clearBrigades) clearedLabels.push('обрані бригади');

    // If resetting a non-primary archived mission, switch Admin cleanly into blank new-mission mode without wiping other operators' root workspace mission
    if (!isWorkspacePrimarySelected) {
      if (anyMissionFieldCleared || options.clearBrigades) {
        setNewMissionOpDraft(makeBlankNewMissionDraft(''));
        setSelectedMissionId(NEW_MISSION_SENTINEL);
      }
      setColumnLocksResetVersion((v) => v + 1);
      if (clearedLabels.length > 0) {
        appendEvent(
          'система',
          'Анульовано параметри після зміни статусу',
          `Очищено форму для наступної місії: ${clearedLabels.join(', ')}`,
          'normal',
          undefined,
          undefined,
          undefined,
          effectiveMission
        );
        setBannerToast({
          text: `Очищено форму для нової місії: ${clearedLabels.join(', ')}`,
          kind: 'info',
        });
      }
      return;
    }

    let nextMission = mission;
    if (anyMissionFieldCleared) {
      nextMission = {
        ...mission,
        id: options.clearId ? '' : mission.id,
        name: options.clearName ? '' : mission.name,
        coordinates: options.clearCoords ? '' : mission.coordinates,
        inSector: options.clearInSector ? '' : mission.inSector,
        locked: false,
        targetStatus: 'Активна',
        completedAt: undefined,
      };
      setMission(nextMission);
    }

    let sanitizedNextRows: CrewOperationRow[] | null = null;
    if (options.clearBrigades) {
      const freshRow: CrewOperationRow = {
        id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        brigade: brigades[0] || DEFAULT_BRIGADES[0],
        crew: '',
        declaredSorties: 0,
        declaredAmmo: 0,
        dispatchedSorties: 0,
        dispatchedAmmo: 0,
        completedSorties: 0,
        completedHits: 0,
        missedHits: 0,
        munition: '',
        outcome: 'Ціль уражено',
        sector: nextMission.coordinates,
        notes: '',
        sortieTime: formatDateTimeUa(new Date()),
      };
      sanitizedNextRows = sanitizeOperationalRows([freshRow]);
      const nextDraft: SortieDraft = {
        rows: sanitizedNextRows,
        activeRowId: freshRow.id,
      };
      clearPendingOpRowsSync();
      setDraft(nextDraft);
      draftRef.current = nextDraft;
    } else if (options.clearCoords) {
      sanitizedNextRows = sanitizeOperationalRows(
        draftRef.current.rows.map((r) => ({ ...r, sector: '' }))
      );
      const nextDraft: SortieDraft = {
        ...draftRef.current,
        rows: sanitizedNextRows,
      };
      clearPendingOpRowsSync();
      setDraft(nextDraft);
      draftRef.current = nextDraft;
    }

    if (isCloudMode && (anyMissionFieldCleared || sanitizedNextRows)) {
      const wsPatch: Parameters<typeof updateWorkspaceFields>[1] = {};
      if (anyMissionFieldCleared) wsPatch.mission = nextMission;
      if (sanitizedNextRows) {
        lastPushedOpRowsJsonRef.current = JSON.stringify(sanitizedNextRows);
        wsPatch.operationalRows = sanitizedNextRows;
      }
      pushWorkspacePatch(wsPatch);
    }

    if (options.clearId) {
      setSelectedMissionId(null);
    }

    // Відновити всі замки стовпців у відкритий стан після скидання параметрів місії
    setColumnLocksResetVersion((v) => v + 1);

    if (clearedLabels.length > 0) {
      appendEvent(
        'система',
        'Анульовано параметри після зміни статусу',
        `Очищено: ${clearedLabels.join(', ')}`,
        'normal',
        undefined,
        undefined,
        undefined,
        effectiveMission
      );
      setBannerToast({
        text: `Анульовано: ${clearedLabels.join(', ')}`,
        kind: 'info',
      });
    }
  };

  const handleSaveChevron = async (dataUrl: string | null) => {
    if (isCloudMode && activeWorkspaceId) {
      if (!requireWriteAccess(true)) {
        throw new Error('Зміна шеврона підрозділу доступна лише адміністратору.');
      }
      await updateWorkspaceFields(activeWorkspaceId, { chevronDataUrl: dataUrl });
    } else {
      setLocalChevron(dataUrl);
    }
    appendEvent(
      'система',
      dataUrl ? 'Оновлено шеврон підрозділу' : 'Видалено шеврон підрозділу',
      activeWorkspace ? `${activeWorkspace.name} (${activeWorkspace.code})` : localUnitProfile.name,
      'normal'
    );
  };

  const handleSaveUnitProfile = async (patch: {
    name: string;
    code: string;
    description: string;
    dutyOfficer: string;
  }) => {
    if (isCloudMode && activeWorkspaceId) {
      if (activeRole === 'admin') {
        await updateWorkspaceProfile(activeWorkspaceId, userUid, {
          name: patch.name,
          code: patch.code,
          description: patch.description,
          dutyOfficer: patch.dutyOfficer,
        });
        setDutyOfficer(patch.dutyOfficer);
      } else if (activeRole === 'operator') {
        await updateWorkspaceFields(activeWorkspaceId, {
          dutyOfficer: patch.dutyOfficer,
        });
        setDutyOfficer(patch.dutyOfficer);
      } else {
        throw new Error('У вас немає прав для редагування відомостей підрозділу.');
      }
    } else {
      setLocalUnitProfile({
        name: patch.name,
        code: patch.code,
        description: patch.description,
      });
      setDutyOfficer(patch.dutyOfficer);
    }
    appendEvent(
      'система',
      'Оновлено відомості підрозділу',
      `${patch.name} (${patch.code}) · Черговий: ${patch.dutyOfficer}`,
      'normal'
    );
    setBannerToast({
      text: `Відомості підрозділу «${patch.name}» збережено`,
      kind: 'success',
    });
  };

  // Firebase Auth initialization (no Google Sheets scope required for login)
  useEffect(() => {
    const unsub = initAuth(
      (authedUser, token) => {
        setUser(authedUser);
        setHasWorkspaceToken(Boolean(token));
      },
      () => {
        setUser(null);
        setHasWorkspaceToken(false);
      }
    );
    return () => unsub();
  }, []);

  // Electron IPC & PWA listeners
  useEffect(() => {
    if (window.desktopAPI?.isDesktop) {
      window.desktopAPI
        .getAppVersion()
        .then((v) => setAppVersion(v))
        .catch(() => {});
      window.desktopAPI
        .getFeedUrl?.()
        .then((bakedUrl) => {
          if (isUsableUpdateFeedUrl(bakedUrl)) {
            setUpdateFeedUrl((prev) => (isUsableUpdateFeedUrl(prev) ? prev : bakedUrl.trim()));
          }
        })
        .catch(() => {});
      const off = window.desktopAPI.onUpdateStatus((payload) => {
        setUpdateStatus(payload);
      });
      return off;
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPwaPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  // Load Drive files & sheet tabs once Workspace permission is granted (optional Google Sheets)
  const refreshDriveFiles = useCallback(async (tokenOverride?: string) => {
    const token = tokenOverride || getAccessToken();
    if (!token) {
      setHasWorkspaceToken(false);
      return;
    }
    setIsGoogleBusy(true);
    setGoogleErrorMsg(null);
    try {
      const files = await listDriveSpreadsheets(token);
      setSpreadsheets(files);
      if (sheetConfig.spreadsheetId) {
        const meta = await getSpreadsheetTabs(token, sheetConfig.spreadsheetId);
        setSheetTabs(meta.tabs);
        if (meta.tabs.length > 0 && !meta.tabs.includes(sheetConfig.tabName)) {
          setSheetConfig((prev) => ({ ...prev, tabName: meta.tabs[0] }));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Помилка завантаження Google Drive.';
      setGoogleErrorMsg(msg);
      if (msg.toLowerCase().includes('401') || msg.toLowerCase().includes('credential')) {
        clearAccessToken();
        setHasWorkspaceToken(false);
      }
    } finally {
      setIsGoogleBusy(false);
    }
  }, [sheetConfig.spreadsheetId, sheetConfig.tabName]);

  // Basic Google Sign-In for Firestore database account (no Google Sheets access requested)
  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setGoogleErrorMsg(null);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setBannerToast({
        text: `Виконано вхід: ${res.user.email || res.user.displayName || 'користувач Google'}`,
        kind: 'success',
      });
      appendEvent(
        'система',
        'Авторизація Google',
        `Акаунт: ${res.user.email || 'користувач Google'}`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не вдалося виконати вхід у Google.';
      setGoogleErrorMsg(msg);
      setBannerToast({ text: msg, kind: 'error' });
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Explicit Google Workspace connection — only when user opens Google Sheets integration
  const handleConnectGoogleWorkspace = async () => {
    setIsLoggingIn(true);
    setGoogleErrorMsg(null);
    try {
      const res = await connectGoogleWorkspace();
      setUser(res.user);
      setHasWorkspaceToken(true);
      setGoogleStatusMsg(`Підключено Google Таблиці: ${res.user.email || res.user.displayName}`);
      appendEvent(
        'синхронізація',
        'Підключено Google Таблиці',
        `Акаунт: ${res.user.email || 'користувач Google'}`,
        'success'
      );
      await refreshDriveFiles(res.accessToken);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не вдалося підключити Google Таблиці.';
      setGoogleErrorMsg(msg);
      setBannerToast({ text: msg, kind: 'error' });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogle();
    const localSnap = readLocalBackupSnapshot();
    const localSheet = readJsonStorage(STORAGE_KEYS.sheetMeta, {
      spreadsheetId: null as string | null,
      spreadsheetName: null as string | null,
      tabName: '',
      autoSync: true,
    });
    const now = new Date();
    const logoutEntry: EventLogEntry = {
      id: `EV-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: now.toISOString(),
      timeFormatted: now.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      dateFormatted: now.toLocaleDateString('uk-UA'),
      category: 'система',
      title: 'Вихід з облікового запису Google',
      details: 'Сесію завершено · Відновлено локальний автономний режим',
      severity: 'normal',
      missionId: localSnap.mission.id,
      missionName: localSnap.mission.name,
      coordinates: localSnap.mission.coordinates,
    };

    clearPendingOpRowsSync();
    inFlightOpRowsCountRef.current = 0;
    lastPushedOpRowsJsonRef.current = null;
    latestRemoteOpRowsRef.current = null;
    restoredWsForUidRef.current = null;
    setActiveWorkspaceId(null);
    setActiveWorkspace(null);
    setMemberships([]);
    setIncomingInvites([]);
    setWsLoaded(false);
    setSortiesLoaded(false);
    setSyncMeta({ fromCache: false, hasPendingWrites: false });
    setMission(localSnap.mission);
    setSorties(localSnap.sorties);
    setEvents([logoutEntry, ...localSnap.events].slice(0, 500));
    setBrigades(localSnap.brigades);
    setCrews(localSnap.crews);
    setMunitions(localSnap.munitions);
    setChannels(localSnap.channels);
    setDutyOfficer(localSnap.dutyOfficer);
    const localDraft = loadInitialDraft(
      localSnap.mission,
      localSnap.brigades,
      localSnap.crews,
      localSnap.munitions
    );
    setDraft(localDraft);
    draftRef.current = localDraft;
    setSheetConfig(localSheet);
    setUser(null);
    setHasWorkspaceToken(false);
    setSpreadsheets([]);
    setSheetTabs([]);
    setGoogleStatusMsg(null);
  };

  const handleSelectSpreadsheet = async (file: GoogleSheetFile) => {
    if (!requireWriteAccess()) return;
    const token = getAccessToken();
    if (!token) {
      setHasWorkspaceToken(false);
      return;
    }
    setIsGoogleBusy(true);
    setGoogleErrorMsg(null);
    try {
      const meta = await getSpreadsheetTabs(token, file.id);
      const firstTab = meta.tabs[0] || '';
      setSheetTabs(meta.tabs);
      setSheetConfig((prev) => ({
        ...prev,
        spreadsheetId: file.id,
        spreadsheetName: file.name,
        tabName: firstTab,
      }));
      pushWorkspacePatch({
        sheetConfig: {
          spreadsheetId: file.id,
          spreadsheetName: file.name,
          sheetTab: firstTab,
          autoSync: sheetConfig.autoSync,
        },
      });
      setGoogleStatusMsg(`Обрано таблицю «${file.name}»`);
    } catch (err) {
      setGoogleErrorMsg(
        err instanceof Error ? err.message : 'Не вдалося прочитати структуру таблиці.'
      );
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const handleCreateSpreadsheet = async (title: string) => {
    if (!requireWriteAccess()) return;
    const token = getAccessToken();
    if (!token) {
      setHasWorkspaceToken(false);
      return;
    }
    setIsGoogleBusy(true);
    setGoogleErrorMsg(null);
    try {
      const cleanTitle = title.trim();
      const created = await createCombatSpreadsheet(token, cleanTitle);
      setSheetTabs([created.sheetTab]);
      setSheetConfig((prev) => ({
        ...prev,
        spreadsheetId: created.spreadsheetId,
        spreadsheetName: cleanTitle,
        tabName: created.sheetTab,
      }));
      pushWorkspacePatch({
        sheetConfig: {
          spreadsheetId: created.spreadsheetId,
          spreadsheetName: cleanTitle,
          sheetTab: created.sheetTab,
          autoSync: sheetConfig.autoSync,
        },
      });
      setGoogleStatusMsg(`Створено нову таблицю «${cleanTitle}» з заголовками обліку.`);
      appendEvent(
        'синхронізація',
        'Створено Google Таблицю',
        `${cleanTitle} · Аркуш: ${created.sheetTab}`,
        'success'
      );
      await refreshDriveFiles(token);
    } catch (err) {
      setGoogleErrorMsg(
        err instanceof Error ? err.message : 'Помилка створення Google Таблиці.'
      );
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const handleAppendSortiesToSheets = async (recordsToSync?: SortieRecord[]) => {
    if (!requireWriteAccess()) return;
    const token = getAccessToken();
    if (!token) {
      setHasWorkspaceToken(false);
      setShowGoogleModal(true);
      return;
    }
    if (!sheetConfig.spreadsheetId || !sheetConfig.tabName) {
      setShowGoogleModal(true);
      setGoogleErrorMsg('Оберіть або створіть Google Таблицю для синхронізації.');
      return;
    }

    const target = recordsToSync || sorties.filter((s) => !s.syncedToSheets);
    if (target.length === 0) {
      setBannerToast({ text: 'Усі вильоти вже записані в Google Таблицю.', kind: 'info' });
      return;
    }

    setIsGoogleBusy(true);
    setGoogleErrorMsg(null);
    try {
      const count = await appendSortiesToSheet(
        token,
        sheetConfig.spreadsheetId,
        sheetConfig.tabName,
        target
      );
      const syncedIds = new Set(target.map((r) => r.id));
      const syncedAt = formatDateTimeUa(new Date());
      if (isCloudMode && activeWorkspaceId && userUid && activeRole !== 'viewer') {
        void markSortiesSyncedDocs(
          activeWorkspaceId,
          userUid,
          target.map((r) => r.id),
          syncedAt
        ).catch(reportFirestoreError);
      } else {
        setSorties((prev) =>
          prev.map((s) =>
            syncedIds.has(s.id) ? { ...s, syncedToSheets: true, sheetsRowSyncedAt: syncedAt } : s
          )
        );
      }
      setGoogleStatusMsg(
        `Успішно записано ${count} рядків у «${sheetConfig.spreadsheetName}» (${sheetConfig.tabName}).`
      );
      setBannerToast({
        text: `Записано в Google Таблицю: ${count} рядків`,
        kind: 'success',
      });
      appendEvent(
        'синхронізація',
        'Онлайн-заповнення Google Таблиці',
        `Додано ${count} запис(ів) у «${sheetConfig.spreadsheetName}»`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Помилка запису в Google Таблицю.';
      setGoogleErrorMsg(msg);
      setBannerToast({ text: msg, kind: 'error' });
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const autoSyncNewRecords = useCallback(
    async (records: SortieRecord[]) => {
      if (!sheetConfig.autoSync || records.length === 0) return;
      const token = getAccessToken();
      if (!token || !sheetConfig.spreadsheetId || !sheetConfig.tabName) return;
      try {
        await appendSortiesToSheet(
          token,
          sheetConfig.spreadsheetId,
          sheetConfig.tabName,
          records
        );
        const syncedIds = new Set(records.map((r) => r.id));
        const syncedAt = formatDateTimeUa(new Date());
        if (isCloudMode && activeWorkspaceId && userUid && activeRole !== 'viewer') {
          void markSortiesSyncedDocs(
            activeWorkspaceId,
            userUid,
            records.map((r) => r.id),
            syncedAt
          ).catch(() => {});
        } else {
          setSorties((prev) =>
            prev.map((s) =>
              syncedIds.has(s.id) ? { ...s, syncedToSheets: true, sheetsRowSyncedAt: syncedAt } : s
            )
          );
        }
      } catch {
        // Keep unsynced status so user can retry manual sync
      }
    },
    [
      sheetConfig.autoSync,
      sheetConfig.spreadsheetId,
      sheetConfig.tabName,
      isCloudMode,
      activeWorkspaceId,
      userUid,
      activeRole,
    ]
  );

  const handleOverwriteSheet = async () => {
    if (!requireWriteAccess()) return;
    const token = getAccessToken();
    if (!token || !sheetConfig.spreadsheetId || !sheetConfig.tabName) return;
    setIsGoogleBusy(true);
    setGoogleErrorMsg(null);
    try {
      const count = await overwriteSheetWithSorties(
        token,
        sheetConfig.spreadsheetId,
        sheetConfig.tabName,
        sorties
      );
      const syncedAt = formatDateTimeUa(new Date());
      if (isCloudMode && activeWorkspaceId && userUid && activeRole !== 'viewer') {
        void markSortiesSyncedDocs(
          activeWorkspaceId,
          userUid,
          sorties.map((s) => s.id),
          syncedAt
        ).catch(reportFirestoreError);
      } else {
        setSorties((prev) =>
          prev.map((s) => ({ ...s, syncedToSheets: true, sheetsRowSyncedAt: syncedAt }))
        );
      }
      setGoogleStatusMsg(`Таблицю повністю оновлено (${count} рядків).`);
      appendEvent(
        'синхронізація',
        'Перезапис Google Таблиці',
        `Оновлено ${count} рядків у «${sheetConfig.spreadsheetName}»`,
        'warning'
      );
    } catch (err) {
      setGoogleErrorMsg(
        err instanceof Error ? err.message : 'Помилка перезапису Google Таблиці.'
      );
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const handlePullFromSheet = async () => {
    if (!requireWriteAccess()) return;
    const token = getAccessToken();
    if (!token || !sheetConfig.spreadsheetId || !sheetConfig.tabName) return;
    setIsGoogleBusy(true);
    setGoogleErrorMsg(null);
    try {
      const loaded = await readSortiesFromSheet(
        token,
        sheetConfig.spreadsheetId,
        sheetConfig.tabName
      );
      if (loaded.length === 0) {
        setGoogleStatusMsg('На обраному аркуші ще немає рядків даних.');
        return;
      }
      const existingIds = new Set(sorties.map((p) => p.id));
      const uniqueNew = loaded.filter((item) => !existingIds.has(item.id));
      if (isOperatorRole && uniqueNew.some((item) => {
        const mId = (item.missionId || '').trim().toUpperCase();
        return Boolean(mId && completedMissionIds.has(mId));
      })) {
        setGoogleErrorMsg('Імпорт записів у завершену місію доступний лише адміністратору.');
        return;
      }
      if (isCloudMode && activeWorkspaceId && userUid) {
        if (!requireWriteAccess()) return;
        if (uniqueNew.length > 0) {
          await batchCreateSortiesDocs(activeWorkspaceId, userUid, uniqueNew);
        }
      } else {
        setSorties((prev) => [...uniqueNew, ...prev]);
      }
      setGoogleStatusMsg(`Завантажено ${loaded.length} рядків з Google Таблиці.`);
      appendEvent(
        'синхронізація',
        'Імпорт із Google Таблиці',
        `Отримано ${loaded.length} запис(ів) з «${sheetConfig.spreadsheetName}»`,
        'success'
      );
    } catch (err) {
      setGoogleErrorMsg(
        err instanceof Error ? err.message : 'Помилка читання Google Таблиці.'
      );
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const handleRecordStage = (
    row: CrewOperationRow,
    stage: 'declared' | 'dispatched' | 'completed' | 'missed',
    amount: number
  ): boolean => {
    if (!requireWriteAccess()) return false;
    if (!isMissionActive) {
      if (isOperatorRole) {
        setBannerToast({
          text: isMissionCompleted
            ? 'Місію завершено — редагування завершених місій доступне лише адміністратору.'
            : 'Немає активної місії — створення нової місії доступне лише адміністратору.',
          kind: 'error',
        });
        return false;
      }
      triggerInactiveMissionWarning();
      setBannerToast({
        text: 'Спочатку активуйте місію (заповніть параметри місії вище та натисніть «Зафіксувати»).',
        kind: 'error',
      });
      return false;
    }
    if (!row.munition.trim()) {
      setBannerToast({
        text: `Спочатку оберіть засіб ураження навпроти бригади ${row.brigade}`,
        kind: 'error',
      });
      return false;
    }

    const entryNow = new Date();
    const entryFormatted = formatDateTimeUa(entryNow);
    const munitionName = row.munition.trim();
    const crewName = row.crew.trim() || 'Розрахунок';

    if (stage === 'declared') {
      appendEvent(
        'екіпажі',
        `${row.brigade} · ${munitionName}: залучено екіпажів (+${amount})`,
        `Зафіксовано в журналі екіпажів · Час занесення: ${entryFormatted}`,
        'normal',
        row.brigade,
        crewName,
        munitionName
      );
      return true;
    }

    const activeInSector =
      typeof effectiveMission.inSector === 'string' && effectiveMission.inSector.trim()
        ? effectiveMission.inSector.trim()
        : undefined;
    const targetMissionIdUpper = normalizeMissionId(effectiveMission.id);
    const targetActivatedAt = effectiveMission.activatedAt || '';

    if (stage === 'dispatched') {
      const newSortie: SortieRecord = {
        id: createSortieId(),
        missionId: effectiveMission.id,
        missionName: effectiveMission.name,
        entryTimestamp: entryNow.toISOString(),
        entryTimeFormatted: entryFormatted,
        sortieTime: entryFormatted,
        brigade: row.brigade,
        crew: crewName,
        munition: munitionName,
        dispatchedSorties: amount,
        dispatchedAmmo: amount,
        completedSorties: 0,
        completedHits: 0,
        missedHits: 0,
        outcome: 'Виліт триває',
        sector: effectiveMission.coordinates,
        inSector: activeInSector,
        notes: row.notes.trim(),
        source: 'Ручний ввід',
        syncedToSheets: false,
      };
      if (isCloudMode && activeWorkspaceId && userUid) {
        createSortieDoc(activeWorkspaceId, userUid, newSortie).catch(reportFirestoreError);
      } else {
        setSorties((prev) => [newSortie, ...prev]);
      }
      void autoSyncNewRecords([newSortie]);
      appendEvent(
        'відправлено',
        `${row.brigade} · ${munitionName}: відправлено (+${amount})`,
        `Зафіксовано в базу · Час занесення: ${entryFormatted}`,
        'normal',
        row.brigade,
        crewName,
        munitionName
      );
      return true;
    }

    if (stage === 'missed') {
      const openOutcome = sorties.find(
        (s) =>
          normalizeMissionId(s.missionId) === targetMissionIdUpper &&
          (!targetActivatedAt || (s.entryTimestamp || '') >= targetActivatedAt) &&
          s.brigade === row.brigade &&
          s.munition === munitionName &&
          s.completedSorties + (s.missedHits || 0) < s.dispatchedSorties
      );
      if (openOutcome) {
        const updated: SortieRecord = {
          ...openOutcome,
          missionId: effectiveMission.id,
          missionName: effectiveMission.name,
          sector: effectiveMission.coordinates,
          inSector: openOutcome.inSector || activeInSector,
          missedHits: (openOutcome.missedHits || 0) + amount,
          outcome: openOutcome.completedHits > 0 ? openOutcome.outcome : 'Повернення БпЛА',
          entryTimestamp: entryNow.toISOString(),
          entryTimeFormatted: entryFormatted,
          syncedToSheets: false,
        };
        if (isCloudMode && activeWorkspaceId && userUid) {
          updateSortieDoc(activeWorkspaceId, userUid, updated).catch(reportFirestoreError);
        } else {
          setSorties((prev) => prev.map((s) => (s.id === openOutcome.id ? updated : s)));
        }
      } else {
        const newSortie: SortieRecord = {
          id: createSortieId(),
          missionId: effectiveMission.id,
          missionName: effectiveMission.name,
          entryTimestamp: entryNow.toISOString(),
          entryTimeFormatted: entryFormatted,
          sortieTime: entryFormatted,
          brigade: row.brigade,
          crew: crewName,
          munition: munitionName,
          dispatchedSorties: 0,
          dispatchedAmmo: 0,
          completedSorties: 0,
          completedHits: 0,
          missedHits: amount,
          outcome: 'Повернення БпЛА',
          sector: effectiveMission.coordinates,
          inSector: activeInSector,
          notes: row.notes.trim(),
          source: 'Ручний ввід',
          syncedToSheets: false,
        };
        if (isCloudMode && activeWorkspaceId && userUid) {
          createSortieDoc(activeWorkspaceId, userUid, newSortie).catch(reportFirestoreError);
        } else {
          setSorties((prev) => [newSortie, ...prev]);
        }
        void autoSyncNewRecords([newSortie]);
      }
      appendEvent(
        'не влучання',
        `${row.brigade} · ${munitionName}: НЕ влучання в ціль (+${amount})`,
        `Зафіксовано в базу · Час занесення: ${entryFormatted}`,
        'warning',
        row.brigade,
        crewName,
        munitionName
      );
      return true;
    }

    const openCompleted = sorties.find(
      (s) =>
        normalizeMissionId(s.missionId) === targetMissionIdUpper &&
        (!targetActivatedAt || (s.entryTimestamp || '') >= targetActivatedAt) &&
        s.brigade === row.brigade &&
        s.munition === munitionName &&
        s.completedSorties + (s.missedHits || 0) < s.dispatchedSorties
    );
    if (openCompleted) {
      const updated: SortieRecord = {
        ...openCompleted,
        missionId: effectiveMission.id,
        missionName: effectiveMission.name,
        sector: effectiveMission.coordinates,
        inSector: openCompleted.inSector || activeInSector,
        completedSorties: openCompleted.completedSorties + amount,
        completedHits: openCompleted.completedHits + amount,
        outcome: 'Ціль уражено',
        entryTimestamp: entryNow.toISOString(),
        entryTimeFormatted: entryFormatted,
        syncedToSheets: false,
      };
      if (isCloudMode && activeWorkspaceId && userUid) {
        updateSortieDoc(activeWorkspaceId, userUid, updated).catch(reportFirestoreError);
      } else {
        setSorties((prev) => prev.map((s) => (s.id === openCompleted.id ? updated : s)));
      }
    } else {
      const newSortie: SortieRecord = {
        id: createSortieId(),
        missionId: effectiveMission.id,
        missionName: effectiveMission.name,
        entryTimestamp: entryNow.toISOString(),
        entryTimeFormatted: entryFormatted,
        sortieTime: entryFormatted,
        brigade: row.brigade,
        crew: crewName,
        munition: munitionName,
        dispatchedSorties: 0,
        dispatchedAmmo: 0,
        completedSorties: amount,
        completedHits: amount,
        missedHits: 0,
        outcome: 'Ціль уражено',
        sector: effectiveMission.coordinates,
        inSector: activeInSector,
        notes: row.notes.trim(),
        source: 'Ручний ввід',
        syncedToSheets: false,
      };
      if (isCloudMode && activeWorkspaceId && userUid) {
        createSortieDoc(activeWorkspaceId, userUid, newSortie).catch(reportFirestoreError);
      } else {
        setSorties((prev) => [newSortie, ...prev]);
      }
      void autoSyncNewRecords([newSortie]);
    }
    appendEvent(
      'влучання',
      `${row.brigade} · ${munitionName}: влучання в ціль (+${amount})`,
      `Ціль уражено · Час занесення: ${entryFormatted}`,
      'success',
      row.brigade,
      crewName,
      munitionName
    );
    return true;
  };

  const handleAdjustStage = (
    row: CrewOperationRow,
    stage: 'declared' | 'dispatched' | 'completed' | 'missed',
    amount: number,
    reason: string
  ): boolean => {
    if (!requireWriteAccess()) return false;
    if (isOperatorRole && !isMissionActive) {
      setBannerToast({
        text: isMissionCompleted
          ? 'Місію завершено — коригування завершеної місії доступне лише адміністратору.'
          : 'Немає активної місії — створення нової місії доступне лише адміністратору.',
        kind: 'error',
      });
      return false;
    }
    const munitionName = row.munition.trim();
    if (!munitionName) {
      setBannerToast({
        text: `Спочатку оберіть засіб ураження навпроти бригади ${row.brigade}`,
        kind: 'error',
      });
      return false;
    }

    const targetMissionIdUpper = normalizeMissionId(effectiveMission.id);
    const targetActivatedAt = effectiveMission.activatedAt || '';

    if (stage === 'declared') {
      const totalAvailable = computeCrewEngagementTotal(
        events,
        row.brigade,
        munitionName,
        effectiveMission.id,
        effectiveMission.activatedAt
      );
      const toDeduct = Math.min(Math.max(1, Math.round(amount)), totalAvailable);
      if (toDeduct <= 0) {
        setBannerToast({
          text: 'У журналі немає значень для відмінусування по цьому рядку.',
          kind: 'info',
        });
        return false;
      }
      const cleanReason = reason.trim().slice(0, 140) || 'Коригування оператором';
      const nextTotal = Math.max(0, totalAvailable - toDeduct);
      appendEvent(
        'екіпажі',
        `${row.brigade} · ${munitionName}: коригування залучено екіпажів (−${toDeduct})`,
        `ПОМІТКА БД: КОРИГУВАННЯ (−${toDeduct}) · Було: ${totalAvailable} → Стало: ${nextTotal} · Причина: ${cleanReason}`,
        'warning',
        row.brigade,
        row.crew.trim() || 'Розрахунок',
        munitionName
      );
      setBannerToast({
        text: `Відмінусовано −${toDeduct} (Залучено екіпажів) із поміткою коригування`,
        kind: 'info',
      });
      return true;
    }

    const getStageVal = (s: SortieRecord): number => {
      if (stage === 'dispatched') return s.dispatchedSorties || 0;
      if (stage === 'completed') return s.completedHits ?? s.completedSorties ?? 0;
      return s.missedHits || 0;
    };

    const matching = sorties
      .filter((s) => {
        if (s.brigade !== row.brigade || s.munition !== munitionName || getStageVal(s) <= 0) {
          return false;
        }
        const sMissionId = normalizeMissionId(s.missionId);
        if (targetMissionIdUpper && sMissionId !== targetMissionIdUpper) {
          return false;
        }
        if (targetActivatedAt && (s.entryTimestamp || '') < targetActivatedAt) {
          return false;
        }
        if (isOperatorRole && sMissionId && completedMissionIds.has(sMissionId)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (b.entryTimestamp || '').localeCompare(a.entryTimestamp || ''));

    const totalAvailable = matching.reduce((sum, s) => sum + getStageVal(s), 0);
    const toDeduct = Math.min(Math.max(1, Math.round(amount)), totalAvailable);
    if (toDeduct <= 0) {
      setBannerToast({
        text: 'У базі немає значень для відмінусування по цьому рядку.',
        kind: 'info',
      });
      return false;
    }

    const stageTitleMap: Record<'dispatched' | 'completed' | 'missed', string> = {
      dispatched: 'Відправлено',
      completed: 'Влучання в ціль',
      missed: 'НЕ влучання в ціль',
    };
    const stageCategoryMap: Record<'dispatched' | 'completed' | 'missed', EventLogEntry['category']> = {
      dispatched: 'відправлено',
      completed: 'влучання',
      missed: 'не влучання',
    };

    const entryNow = new Date();
    const entryFormatted = formatDateTimeUa(entryNow);
    const cleanReason = reason.trim().slice(0, 140) || 'Коригування оператором';
    const updatesById = new Map<string, SortieRecord>();
    let remaining = toDeduct;

    for (const s of matching) {
      if (remaining <= 0) break;
      const curVal = getStageVal(s);
      const dec = Math.min(curVal, remaining);
      remaining -= dec;

      const marker = `[КОРИГУВАННЯ -${dec} ${stageTitleMap[stage]} · ${entryFormatted} · ${cleanReason}]`;
      const combinedNotes = s.notes ? `${s.notes} ${marker}` : marker;
      const clippedNotes =
        combinedNotes.length > 600
          ? combinedNotes.slice(combinedNotes.length - 600)
          : combinedNotes;

      const updated: SortieRecord = {
        ...s,
        dispatchedSorties:
          stage === 'dispatched'
            ? Math.max(0, (s.dispatchedSorties || 0) - dec)
            : s.dispatchedSorties,
        dispatchedAmmo:
          stage === 'dispatched' ? Math.max(0, (s.dispatchedAmmo || 0) - dec) : s.dispatchedAmmo,
        completedSorties:
          stage === 'completed'
            ? Math.max(0, (s.completedSorties || 0) - dec)
            : s.completedSorties,
        completedHits:
          stage === 'completed' ? Math.max(0, (s.completedHits || 0) - dec) : s.completedHits,
        missedHits:
          stage === 'missed' ? Math.max(0, (s.missedHits || 0) - dec) : s.missedHits || 0,
        notes: clippedNotes,
        hasCorrection: true,
        lastCorrectionNote: marker.slice(0, 300),
        syncedToSheets: false,
      };
      updatesById.set(s.id, updated);
    }

    if (isCloudMode && activeWorkspaceId && userUid) {
      updatesById.forEach((updated) => {
        updateSortieDoc(activeWorkspaceId, userUid, updated).catch(reportFirestoreError);
      });
    } else {
      setSorties((prev) => prev.map((s) => updatesById.get(s.id) || s));
    }

    const nextTotal = Math.max(0, totalAvailable - toDeduct);
    appendEvent(
      stageCategoryMap[stage],
      `${row.brigade} · ${munitionName}: коригування ${stageTitleMap[stage].toLowerCase()} (−${toDeduct})`,
      `ПОМІТКА БД: КОРИГУВАННЯ (−${toDeduct}) · Було: ${totalAvailable} → Стало: ${nextTotal} · Причина: ${cleanReason}`,
      'warning',
      row.brigade,
      row.crew.trim() || 'Розрахунок',
      munitionName
    );
    setBannerToast({
      text: `Відмінусовано −${toDeduct} (${stageTitleMap[stage]}) · Запис позначено як [КОРИГУВАННЯ]`,
      kind: 'info',
    });
    return true;
  };


  // Excel Import Commit
  const handleConfirmExcelImport = async (records: SortieRecord[], fileName: string) => {
    if (!requireWriteAccess()) return;
    if (isOperatorRole) {
      const touchesCompleted = records.some((r) => {
        const mId = normalizeMissionId(r.missionId || effectiveMission.id);
        return Boolean(mId && completedMissionIds.has(mId));
      });
      if (touchesCompleted || isMissionCompleted || !isMissionActive) {
        setBannerToast({
          text: isMissionCompleted || touchesCompleted
            ? 'Імпорт даних у завершену місію доступний лише адміністратору.'
            : 'Імпорт вильотів можливий лише за наявності активної місії.',
          kind: 'error',
        });
        return;
      }
    }
    const stamp = formatDateTimeUa(new Date());
    if (isCloudMode && activeWorkspaceId && userUid) {
      try {
        await batchCreateSortiesDocs(activeWorkspaceId, userUid, records);
      } catch (err) {
        reportFirestoreError(err);
        return;
      }
    } else {
      setSorties((prev) => [...records, ...prev]);
    }
    setLastExcelImportAt(formatTimeUa(new Date()));
    appendEvent(
      'імпорт',
      `Імпорт Excel: ${fileName}`,
      `Завантажено ${records.length} бойових вильотів · Час занесення: ${stamp}`,
      'success'
    );
    setBannerToast({
      text: `Імпортовано ${records.length} записів із Excel (${fileName})`,
      kind: 'success',
    });
    void autoSyncNewRecords(records);
  };

  const handleTriggerAlert = () => {
    if (!requireWriteAccess()) return;
    const stamp = formatDateTimeUa(new Date());
    const activeRow =
      effectiveDraftRef.current.rows.find(
        (r) => r.id === effectiveDraftRef.current.activeRowId
      ) || effectiveDraftRef.current.rows[0];
    appendEvent(
      'тривога',
      'Тривога / Посилена готовність',
      `Оголошено черговим (${dutyOfficer}) о ${stamp}`,
      'alert',
      activeRow?.brigade,
      activeRow?.crew || undefined
    );
    setBannerToast({
      text: `Сигнал тривоги зафіксовано у журналі подій (${formatTimeUa(new Date())})`,
      kind: 'error',
    });
  };

  const handleCycleChannel = (id: string) => {
    if (!requireWriteAccess()) return;
    const nextChannels: ChannelStatus[] = channels.map((ch) => {
      if (ch.id !== id) return ch;
      if (ch.state === 'ok') {
        return { ...ch, statusText: 'Перевірити', state: 'warning' };
      }
      if (ch.state === 'warning') {
        return { ...ch, statusText: 'Збій каналу', state: 'alert' };
      }
      return {
        ...ch,
        statusText: id === 'radio' ? 'Штатно' : 'Передати',
        state: 'ok',
      };
    });
    setChannels(nextChannels);
    if (isCloudMode) {
      pushWorkspacePatch({ channels: nextChannels });
    }
  };

  const handleCheckUpdates = async () => {
    if (window.desktopAPI?.isDesktop) {
      setUpdateStatus({ state: 'checking', message: 'Перевірка оновлень через Electron...' });
      if (isUsableUpdateFeedUrl(updateFeedUrl)) {
        await window.desktopAPI.setFeedUrl(updateFeedUrl.trim());
      }
      await window.desktopAPI.checkForUpdates();
      return;
    }

    if (!updateFeedUrl.trim()) {
      setUpdateStatus({
        state: 'error',
        message: 'Вкажіть URL сервера автооновлень (наприклад, GitHub Releases).',
      });
      return;
    }

    setUpdateStatus({ state: 'checking', message: 'Перевірка маніфесту latest.yml...' });
    try {
      const targetUrl = `${updateFeedUrl.replace(/\/$/, '')}/latest.yml`;
      const res = await fetch(targetUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const match = text.match(/version:\s*([^\s]+)/i);
      const remoteVersion = match ? match[1].trim() : appVersion;
      const notesMatch = text.match(/releaseNotes:\s*\|\s*\r?\n([\s\S]*)$/i);
      const releaseNotes = notesMatch
        ? notesMatch[1]
            .split(/\r?\n/)
            .map((line) => line.replace(/^\s{2}/, '').trimEnd())
            .filter((line) => line.trim().length > 0)
            .join('\n')
        : undefined;
      if (remoteVersion !== appVersion) {
        setUpdateStatus({
          state: 'available',
          version: remoteVersion,
          releaseNotes,
          message: `Доступна нова версія v${remoteVersion}. Завантажте оновлений пакет інсталятора.`,
        });
      } else {
        setUpdateStatus({
          state: 'up-to-date',
          version: remoteVersion,
          releaseNotes,
          message: `Встановлено актуальну версію v${remoteVersion} (перевірено ${formatTimeUa(
            new Date()
          )}).`,
        });
      }
      appendEvent(
        'система',
        'Перевірка автооновлення',
        `Маніфест latest.yml: версія ${remoteVersion}`,
        'normal'
      );
    } catch {
      setUpdateStatus({
        state: 'error',
        message: 'Не вдалося отримати маніфест оновлень за вказаним URL.',
      });
    }
  };

  const handleInstallUpdateFromFile = async () => {
    if (!window.desktopAPI?.installFromFile) return;
    const res = await window.desktopAPI.installFromFile();
    if (res?.ok) {
      setUpdateStatus({
        state: 'downloaded',
        message: 'Запуск інсталятора оновлення... Програму буде перезапущено.',
      });
    } else if (res && !res.canceled && res.error) {
      setUpdateStatus({
        state: 'error',
        message: `Не вдалося запустити інсталятор: ${res.error}`,
      });
    }
  };

  const handleInstallPwa = async () => {
    if (!deferredPwaPrompt) return;
    await deferredPwaPrompt.prompt();
    const choice = await deferredPwaPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      appendEvent(
        'система',
        'Встановлено ПК-додаток',
        'Веб-додаток встановлено на робочий стіл',
        'success'
      );
    }
    setDeferredPwaPrompt(null);
  };


  const canDeleteSortie = useCallback(
    (s: SortieRecord): boolean => {
      if (isViewerReadOnly) return false;
      if (isOperatorRole) {
        const mId = (s.missionId || '').trim().toUpperCase();
        if (mId && completedMissionIds.has(mId)) return false;
      }
      return true;
    },
    [isViewerReadOnly, isOperatorRole, completedMissionIds]
  );

  const handleDeleteSortie = (id: string) => {
    if (!requireWriteAccess()) return;
    const target = sorties.find((s) => s.id === id);
    if (isOperatorRole && target) {
      const mId = (target.missionId || '').trim().toUpperCase();
      if (mId && completedMissionIds.has(mId)) {
        setBannerToast({
          text: `Місію ${target.missionId} завершено — видалення записів завершеної місії доступне лише адміністратору.`,
          kind: 'error',
        });
        return;
      }
    }
    if (isCloudMode && activeWorkspaceId) {
      deleteSortieDoc(activeWorkspaceId, id).catch(reportFirestoreError);
    } else {
      setSorties((prev) => prev.filter((s) => s.id !== id));
    }
    appendEvent(
      'система',
      `Видалено запис ${id}`,
      isCloudMode ? 'Запис видалено з бази підрозділу' : 'Запис прибрано з локального реєстру',
      'warning'
    );
  };

  const handleClearEvents = () => {
    if (isCloudMode && activeWorkspaceId) {
      if (!requireWriteAccess(true)) return;
      clearEventsDocs(
        activeWorkspaceId,
        events.map((e) => e.id)
      ).catch(reportFirestoreError);
      return;
    }
    setEvents([]);
  };

  const canEditSortieRecord = useCallback(
    () => Boolean(isCloudMode && activeRole === 'admin'),
    [isCloudMode, activeRole]
  );

  const handleOpenAdminEditSortie = useCallback(
    (s: SortieRecord) => {
      if (!isCloudMode || activeRole !== 'admin') {
        setBannerToast({
          text: 'Редагування бази даних доступне лише адміністратору підрозділу.',
          kind: 'error',
        });
        return;
      }
      setAdminEditSortieId(s.id);
      setWorkspaceModalTab('database');
      setShowWorkspaceModal(true);
    },
    [isCloudMode, activeRole]
  );

  const handleAdminUpdateSortie = async (updated: SortieRecord) => {
    if (!isCloudMode || activeRole !== 'admin' || !activeWorkspaceId || !userUid) {
      throw new Error('Редагування бази даних доступне лише адміністратору підрозділу.');
    }
    await updateSortieDoc(activeWorkspaceId, userUid, updated);
    appendEvent(
      'система',
      `Адмін: змінено запис ${updated.id}`,
      `Місія: ${updated.missionId || '—'} · ${updated.brigade || '—'} · Відпр: ${updated.dispatchedSorties}, Влуч: ${updated.completedHits}, Не влуч: ${updated.missedHits || 0}`,
      'warning',
      updated.brigade,
      updated.crew,
      updated.munition
    );
  };

  const handleAdminDeleteSortie = async (sortieId: string) => {
    if (!isCloudMode || activeRole !== 'admin' || !activeWorkspaceId) {
      throw new Error('Видалення записів із бази даних доступне лише адміністратору підрозділу.');
    }
    await deleteSortieDoc(activeWorkspaceId, sortieId);
    appendEvent(
      'система',
      `Адмін: видалено запис ${sortieId}`,
      'Запис вильоту прибрано з бази даних підрозділу',
      'warning'
    );
  };

  const handleAdminUpdateEvent = async (entry: EventLogEntry) => {
    if (!isCloudMode || activeRole !== 'admin' || !activeWorkspaceId) {
      throw new Error('Редагування подій у базі даних доступне лише адміністратору підрозділу.');
    }
    await updateEventDoc(activeWorkspaceId, entry);
  };

  const handleAdminDeleteEvent = async (eventId: string) => {
    if (!isCloudMode || activeRole !== 'admin' || !activeWorkspaceId) {
      throw new Error('Видалення подій із бази даних доступне лише адміністратору підрозділу.');
    }
    await deleteEventDoc(activeWorkspaceId, eventId);
  };

  const handleAdminClearEvents = async () => {
    if (!isCloudMode || activeRole !== 'admin' || !activeWorkspaceId) {
      throw new Error('Очищення журналу бази даних доступне лише адміністратору підрозділу.');
    }
    await clearEventsDocs(
      activeWorkspaceId,
      events.map((e) => e.id)
    );
  };

  const handleAdminUpdateDictionaries = async (patch: {
    brigades?: string[];
    crews?: string[];
    munitions?: string[];
  }) => {
    if (!isCloudMode || activeRole !== 'admin' || !activeWorkspaceId) {
      throw new Error('Редагування довідників бази даних доступне лише адміністратору підрозділу.');
    }
    await updateWorkspaceFields(activeWorkspaceId, patch);
  };

  const handleExportExcel = () => {
    const exportSorties = isViewerReadOnly ? displaySorties : sorties;
    const exportEvents = isViewerReadOnly ? displayEvents : events;
    const exportMission = isViewerReadOnly ? displayMission : effectiveMission;
    exportSortiesToExcel(exportSorties, exportEvents, exportMission);
    appendEvent(
      'імпорт',
      'Експорт в Excel',
      `Експортовано ${exportSorties.length} вильотів у .xlsx`,
      'success'
    );
  };

  const unsyncedCount = sorties.filter((s) => !s.syncedToSheets).length;

  const toggleFullscreen = () => {
    if (window.desktopAPI?.isDesktop) {
      window.desktopAPI.maximizeWindow();
    } else if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const closeHelpModal = useCallback(() => setShowHelpModal(false), []);
  const { dialogRef: helpDialogRef, backdropProps: helpBackdropProps } = useBackdropClose(
    showHelpModal,
    closeHelpModal
  );

  return (
    <div className="min-h-screen bg-[#161B20] text-[#E6ECE2] flex flex-col">
      {/* Top Window Bar (matching screenshot header) */}
      <header className="desktop-drag-region h-10 bg-[#1C2229] border-b border-[#2D3743] px-3 flex items-center justify-between gap-4 select-none shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRailExpanded((v) => !v)}
            aria-label="Перемкнути бічне меню"
            className="p-1.5 rounded hover:bg-[#27303A] text-[#AEBECA] cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono-tabular text-[#8999A8] hidden sm:inline">
            v{appVersion}
          </span>
        </div>

        <div className="font-display text-sm sm:text-base tracking-wider text-[#D7E0E8] uppercase truncate text-center">
          Координаційний центр супроводу бою
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowWorkspaceModal(true)}
            title="Керування базою даних Firestore, підрозділами та доступом"
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              isCloudMode
                ? 'bg-[#212F23] hover:bg-[#293B2C] border-[#4B6B4F] text-[#D2EBD3]'
                : 'bg-[#242D37] hover:bg-[#2F3B48] border-[#3B4958] text-[#C8D6E3]'
            }`}
          >
            {isCloudMode && !isOnline ? (
              <CloudOff className="w-3 h-3 text-[#E6B86A]" />
            ) : (
              <Database className={`w-3 h-3 ${isCloudMode ? 'text-[#89CC8E]' : 'text-[#8FA3B5]'}`} />
            )}
            <span className="max-w-[160px] truncate">
              {isCloudMode && activeMembership
                ? `${activeMembership.workspaceCode} · ${ROLE_LABELS[activeMembership.role]}`
                : 'Локальна БД'}
            </span>
            {isCloudMode && !isOnline && (
              <span className="hidden lg:inline text-[10px] text-[#E6B86A]">· Офлайн</span>
            )}
            {isCloudMode && isOnline && syncMeta.hasPendingWrites && (
              <span className="hidden lg:inline text-[10px] text-[#9CC4E8]">· Синхр…</span>
            )}
            {incomingInvites.length > 0 && (
              <span className="text-[10px] font-mono-tabular text-[#9FD37D]">
                (+{incomingInvites.length})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowInstallerModal(true)}
            title="Інсталятор ПК та автооновлення"
            className="px-2 py-1 rounded bg-[#242D37] hover:bg-[#2F3B48] border border-[#3B4958] text-[11px] text-[#C8D6E3] flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span className="hidden md:inline">ПК-інсталятор</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('events')}
            title="Перейти до журналу подій"
            className="p-1.5 rounded hover:bg-[#27303A] text-[#AEBECA] relative cursor-pointer"
          >
            <Bell className="w-4 h-4" />
          </button>
          {window.desktopAPI?.isDesktop && (
            <button
              type="button"
              onClick={() => window.desktopAPI?.minimizeWindow()}
              aria-label="Згорнути"
              className="p-1.5 rounded hover:bg-[#27303A] text-[#AEBECA] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="На весь екран"
            className="p-1.5 rounded hover:bg-[#27303A] text-[#AEBECA] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          {window.desktopAPI?.isDesktop && (
            <button
              type="button"
              onClick={() => window.desktopAPI?.closeWindow()}
              aria-label="Закрити"
              className="p-1.5 rounded hover:bg-[#6D2A2A] text-[#AEBECA] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Left Vertical Icon Rail (matching screenshot) */}
        <aside
          aria-label="Головна навігація"
          className={`bg-[#192026] border-r border-[#2B3540] flex flex-col justify-between py-2 shrink-0 transition-all ${
            railExpanded ? 'w-52' : 'w-13'
          }`}
        >
          <nav className="space-y-1 px-1.5">
            {[
              {
                id: 'command' as const,
                icon: LayoutGrid,
                label: 'Кабінет чергового',
                onClick: () => setActiveTab('command'),
                active: activeTab === 'command',
              },
              {
                id: 'registry' as const,
                icon: ListChecks,
                label: 'Реєстр вильотів',
                onClick: () => setActiveTab('registry'),
                active: activeTab === 'registry',
              },
              {
                id: 'events' as const,
                icon: Radio,
                label: 'Журнал подій',
                onClick: () => setActiveTab('events'),
                active: activeTab === 'events',
              },
              {
                id: 'summary' as const,
                icon: BarChart3,
                label: 'Статистика та аналітика',
                onClick: () => setActiveTab('summary'),
                active: activeTab === 'summary',
              },
              ...(isViewerReadOnly
                ? []
                : [
                    {
                      id: 'excel' as const,
                      icon: FileSpreadsheet,
                      label: 'Імпорт / Експорт Excel',
                      onClick: () => setShowExcelModal(true),
                      active: showExcelModal,
                    },
                    {
                      id: 'sheets' as const,
                      icon: Sheet,
                      label: 'Google Таблиці та Drive',
                      onClick: () => setShowGoogleModal(true),
                      active: showGoogleModal,
                    },
                  ]),
              {
                id: 'unit-profile' as const,
                icon: Shield,
                label: 'Кабінет підрозділу',
                onClick: () => {
                  setWorkspaceModalTab('profile');
                  setShowWorkspaceModal(true);
                },
                active: showWorkspaceModal && workspaceModalTab === 'profile',
              },
              {
                id: 'workspaces' as const,
                icon: Database,
                label: 'Підрозділи та БД',
                onClick: () => {
                  setWorkspaceModalTab('spaces');
                  setShowWorkspaceModal(true);
                },
                active: showWorkspaceModal && workspaceModalTab !== 'profile',
              },
              {
                id: 'crews' as const,
                icon: Users,
                label: 'Екіпажі та бригади',
                onClick: () => setActiveTab('command'),
                active: false,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={item.label}
                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded text-xs font-medium transition-colors cursor-pointer ${
                    item.active
                      ? 'bg-[#3C4936] text-[#E8F1DF] border border-[#5C6E52]'
                      : 'text-[#8F9FAD] hover:bg-[#232C35] hover:text-[#DCE6EE] border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {railExpanded && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          <div className="space-y-1 px-1.5 pt-2 border-t border-[#26303B]">
            <button
              type="button"
              onClick={() => setShowInstallerModal(true)}
              title="Інсталятор ПК та автооновлення"
              className="w-full flex items-center gap-3 px-2.5 py-2 rounded text-xs font-medium text-[#8F9FAD] hover:bg-[#232C35] hover:text-[#DCE6EE] cursor-pointer"
            >
              <PackageCheck className="w-4 h-4 shrink-0" />
              {railExpanded && <span className="truncate">Оновлення ПК</span>}
            </button>
            <button
              type="button"
              onClick={() => setShowHelpModal(true)}
              title="Довідка оператора"
              className="w-full flex items-center gap-3 px-2.5 py-2 rounded text-xs font-medium text-[#8F9FAD] hover:bg-[#232C35] hover:text-[#DCE6EE] cursor-pointer"
            >
              <HelpCircle className="w-4 h-4 shrink-0" />
              {railExpanded && <span className="truncate">Довідка</span>}
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 p-3 sm:p-4 space-y-3 overflow-y-auto">
          {/* Sub-header Banner: КАБІНЕТ ЧЕРГОВОГО БИТВИ + Live Time + Duty Officer + Google Auth */}
          <div className="bg-[#1C232A] border border-[#2D3844] rounded px-4 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceModalTab('profile');
                  setShowWorkspaceModal(true);
                }}
                title="Кабінет підрозділу: редагувати відомості та шеврон"
                className={`shrink-0 flex items-center justify-center rounded transition-colors cursor-pointer ${
                  (isCloudMode ? activeWorkspace?.chevronDataUrl : localChevron)
                    ? 'w-11 h-11 sm:w-12 sm:h-12 bg-[#141A1F] border border-[#3E4E42] hover:border-[#7AA65B] p-0.5 overflow-hidden'
                    : 'w-9 h-9 bg-[#171E24] border border-[#2F3B46] hover:border-[#6A8357] hidden sm:flex'
                }`}
              >
                {(isCloudMode ? activeWorkspace?.chevronDataUrl : localChevron) ? (
                  <img
                    src={(isCloudMode ? activeWorkspace?.chevronDataUrl : localChevron) || ''}
                    alt="Шеврон підрозділу"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Shield className="w-5 h-5 text-[#96AD7A]" />
                )}
              </button>
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-[#EDF2EA] uppercase leading-none">
                  Кабінет чергового битви
                </h1>
                <div className="text-xs text-[#91A2B2] mt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceModalTab('profile');
                      setShowWorkspaceModal(true);
                    }}
                    title="Відкрити кабінет підрозділу"
                    className="text-[#CBD8C2] hover:text-[#EDF4E8] underline-offset-2 hover:underline cursor-pointer font-medium"
                  >
                    {isCloudMode && activeWorkspace
                      ? `${activeWorkspace.name} (${activeWorkspace.code})`
                      : `${localUnitProfile.name} (${localUnitProfile.code})`}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span>Облік бойових вильотів</span>
                  <span aria-hidden="true">·</span>
                  <span>Записів у реєстрі: {sorties.length}</span>
                  <span aria-hidden="true">·</span>
                  <span className={isCloudMode ? 'text-[#87C991]' : 'text-[#8FA3B5]'}>
                    {isCloudMode ? 'БД: Firestore (хмарна)' : 'БД: Локальна'}
                  </span>
                  {sheetConfig.spreadsheetName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#87C991]">
                        Google Таблиця: {sheetConfig.spreadsheetName}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {/* Live Date / Time */}
              <div className="text-right">
                <div className="flex items-center justify-end gap-1.5 text-sm font-mono-tabular font-semibold text-[#E5EDE0]">
                  <Calendar className="w-3.5 h-3.5 text-[#90A682]" />
                  <span>{formatDateTimeUa(now)}</span>
                </div>
                <div className="text-xs text-[#91A2B2] flex items-center justify-end gap-2 mt-0.5">
                  <span>Зв’язок та бойова готовність</span>
                  <span aria-hidden="true">·</span>
                  {editingOfficer ? (
                    <input
                      type="text"
                      value={dutyOfficer}
                      onChange={(e) => setDutyOfficer(e.target.value)}
                      onBlur={() => {
                        setEditingOfficer(false);
                        pushWorkspacePatch({ dutyOfficer });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setEditingOfficer(false);
                          pushWorkspacePatch({ dutyOfficer });
                        }
                      }}
                      autoFocus
                      className="tactical-input rounded px-1.5 py-0.5 text-xs w-36"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireWriteAccess()) return;
                        setEditingOfficer(true);
                      }}
                      title={
                        isViewerReadOnly
                          ? 'Режим спостерігача: лише перегляд'
                          : 'Натисніть, щоб змінити чергового'
                      }
                      className="text-[#D4E0CD] hover:underline cursor-pointer"
                    >
                      Черговий: {dutyOfficer}
                    </button>
                  )}
                </div>
              </div>

              {/* Google Account Sign-In for Firestore DB (no Sheets permissions required) */}
              {!user ? (
                <GoogleSignInButton
                  onClick={handleGoogleLogin}
                  disabled={isLoggingIn}
                  label={isLoggingIn ? 'Вхід...' : 'Увійти через Google'}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceModalTab('spaces');
                    setShowWorkspaceModal(true);
                  }}
                  title="Керування акаунтом та базою даних Firestore"
                  className="px-3 py-1.5 rounded bg-[#243429] hover:bg-[#2D4233] border border-[#496B52] text-xs font-medium text-[#D6F2DB] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Database className="w-4 h-4 text-[#7CD68B]" />
                  <span>{user.email || user.displayName || 'Google підключено'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Toast Feedback Banner */}
          {bannerToast && (
            <div
              className={`px-3.5 py-2 rounded border text-xs font-medium flex items-center justify-between gap-2 ${
                bannerToast.kind === 'error'
                  ? 'bg-[#3C2224] border-[#823E43] text-[#F7C2C2]'
                  : bannerToast.kind === 'success'
                  ? 'bg-[#1F3425] border-[#42704D] text-[#C6F2CF]'
                  : 'bg-[#212D38] border-[#3C5165] text-[#D1E3F5]'
              }`}
            >
              <span>{bannerToast.text}</span>
              <button
                type="button"
                onClick={() => setBannerToast(null)}
                className="text-current opacity-80 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Read-only notice for Viewer role */}
          {isViewerReadOnly && (
            <div className="px-3.5 py-1.5 rounded border border-[#3B4C5D] bg-[#1C252E] text-[11px] text-[#B9CBDC] flex items-center gap-2">
              <Eye className="w-3.5 h-3.5 text-[#8EB4D8] shrink-0" />
              <span>
                Режим <strong>Спостерігач</strong> у просторі «{activeWorkspace?.name || activeMembership?.workspaceName}» — перегляд активних і завершених місій, статистика, склади підрозділів та експорт Excel (координати скорочено).
              </span>
            </div>
          )}

          {/* Static Collective Strike Mission Context Bar */}
          <MissionContextBar
            mission={displayMission}
            brigades={brigades}
            missionHistory={missionHistory}
            isCreatingNewMission={isCreatingNewMission}
            hasOperationalUnsavedChanges={hasOperationalUnsavedChanges}
            warnPulseKey={inactiveMissionPulseKey}
            canCreateMission={canCreateMission}
            canEditActiveMission={canEditActiveMission}
            canEditCompletedMission={canEditCompletedMission}
            canCompleteMission={canCompleteMission}
            isViewer={isViewerReadOnly}
            onSelectMission={handleSelectMissionFromCatalog}
            onStartNewMission={handleStartNewMission}
            onSaveMission={handleSaveMission}
            onCompleteMission={handleCompleteMission}
            onResetAfterStatus={handleResetAfterStatus}
          />

          {/* Tactical Tab Strip + Action Buttons ("Передати" / "Тривога") */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              {[
                { id: 'command' as const, label: 'ЕКІПАЖ / ПІЛОТИ' },
                { id: 'registry' as const, label: 'РЕЄСТР ВИЛЬОТІВ' },
                { id: 'events' as const, label: 'ЖУРНАЛ ПОДІЙ' },
                { id: 'summary' as const, label: 'СТАТИСТИКА' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3.5 py-1.5 rounded-t text-xs font-semibold tracking-wide whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTab === t.id
                      ? 'tactical-btn-olive'
                      : 'bg-[#232B33] hover:bg-[#2C3640] border border-[#36424E] text-[#AEBAC6]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {!isViewerReadOnly && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowExcelModal(true)}
                  className="px-3 py-1.5 rounded bg-[#25313D] hover:bg-[#31404F] border border-[#435669] text-xs font-medium text-[#E0EBF5] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Імпорт Excel</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    !hasWorkspaceToken || !sheetConfig.spreadsheetId
                      ? setShowGoogleModal(true)
                      : handleAppendSortiesToSheets()
                  }
                  disabled={isGoogleBusy}
                  className="px-3.5 py-1.5 rounded bg-[#2D3933] hover:bg-[#394A41] border border-[#52695D] text-xs font-semibold text-[#E5F2E8] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {isGoogleBusy
                      ? 'Передача...'
                      : `Передати в Google (${unsyncedCount})`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerAlert}
                  className="tactical-btn-alert px-3.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Тривога</span>
                </button>
              </div>
            )}
          </div>

          {/* Active Workspace Content */}
          {activeTab === 'command' && (
            <div className="space-y-3">
              {/* 6-Column Tactical Operational Panels */}
              <OperationalPanels
                mission={displayMission}
                draft={displayDraft}
                sorties={displaySorties}
                events={displayEvents}
                brigades={brigades}
                munitions={munitions}
                columnLocksResetVersion={columnLocksResetVersion}
                inactiveWarnPulseKey={inactiveMissionPulseKey}
                readOnly={isViewerReadOnly || (isOperatorRole && !isMissionActive)}
                readOnlyReason={
                  isViewerReadOnly
                    ? undefined
                    : isOperatorRole && !isMissionActive
                    ? isMissionCompleted
                      ? 'Місію завершено — редагування завершених місій доступне лише адміністратору.'
                      : 'Немає активної місії — створення нової місії доступне лише адміністратору.'
                    : undefined
                }
                onInactiveMissionInteract={triggerInactiveMissionWarning}
                onChangeDraft={(patch) => {
                  const prevDraft = effectiveDraftRef.current;
                  if (patch.rows && isViewerReadOnly) {
                    requireWriteAccess();
                    return;
                  }
                  if (patch.rows && isOperatorRole && !isMissionActive) {
                    setBannerToast({
                      text: isMissionCompleted
                        ? 'Місію завершено — редагування завершених місій доступне лише адміністратору.'
                        : 'Немає активної місії — створення нової місії доступне лише адміністратору.',
                      kind: 'error',
                    });
                    return;
                  }
                  const nextDraft: SortieDraft = {
                    ...prevDraft,
                    ...patch,
                  };
                  effectiveDraftRef.current = nextDraft;

                  if (isCreatingNewMission) {
                    setNewMissionOpDraft(nextDraft);
                    return;
                  }

                  if (!isWorkspacePrimarySelected) {
                    const idKey = normalizeMissionId(effectiveMission.id);
                    if (idKey) {
                      setSecondaryDraftsByMissionId((prev) => ({
                        ...prev,
                        [idKey]: nextDraft,
                      }));
                    }
                    return;
                  }

                  setDraft(nextDraft);
                  draftRef.current = nextDraft;

                  if (patch.rows && isCloudMode && activeWorkspaceId && activeRole !== 'viewer') {
                    const prevRows = prevDraft.rows;
                    const nextRows = nextDraft.rows;
                    const immediateSync =
                      prevRows.length !== nextRows.length ||
                      nextRows.some((nr, idx) => {
                        const pr = prevRows[idx];
                        if (!pr || pr.id !== nr.id) return true;
                        if (
                          pr.brigade !== nr.brigade ||
                          pr.munition !== nr.munition ||
                          pr.crew !== nr.crew
                        ) {
                          return true;
                        }
                        if (
                          (pr.declaredSorties > 0 && nr.declaredSorties === 0) ||
                          (pr.dispatchedSorties > 0 && nr.dispatchedSorties === 0) ||
                          (pr.completedSorties > 0 && nr.completedSorties === 0) ||
                          (pr.missedHits > 0 && nr.missedHits === 0)
                        ) {
                          return true;
                        }
                        return false;
                      });
                    scheduleOperationalRowsSync(nextRows, immediateSync);
                  }
                }}
                onAddBrigade={(name) => {
                  if (!requireWriteAccess()) return;
                  if (isOperatorRole && !isMissionActive) {
                    setBannerToast({
                      text: isMissionCompleted
                        ? 'Місію завершено — редагування завершених місій доступне лише адміністратору.'
                        : 'Немає активної місії — створення нової місії доступне лише адміністратору.',
                      kind: 'error',
                    });
                    return;
                  }
                  if (brigades.includes(name)) return;
                  const next = [...brigades, name];
                  setBrigades(next);
                  pushWorkspacePatch({ brigades: next });
                }}
                onQuickStepLog={(label, cat, brigade, crew, munition) => {
                  if (!requireWriteAccess()) return;
                  if (!isMissionActive) {
                    if (isOperatorRole) {
                      setBannerToast({
                        text: isMissionCompleted
                          ? 'Місію завершено — редагування завершених місій доступне лише адміністратору.'
                          : 'Немає активної місії — створення нової місії доступне лише адміністратору.',
                        kind: 'error',
                      });
                      return;
                    }
                    triggerInactiveMissionWarning();
                    setBannerToast({
                      text: 'Спочатку активуйте місію (заповніть параметри місії вище та натисніть «Зафіксувати»).',
                      kind: 'error',
                    });
                    return;
                  }
                  if (!munition) {
                    setBannerToast({
                      text: `Спочатку оберіть засіб ураження навпроти бригади ${brigade || ''}`,
                      kind: 'error',
                    });
                    return;
                  }
                  appendEvent(
                    cat,
                    label,
                    `${brigade || ''} · ${munition} · Час занесення: ${formatDateTimeUa(
                      new Date()
                    )}`,
                    cat === 'влучання'
                      ? 'success'
                      : cat === 'не влучання'
                      ? 'warning'
                      : 'normal',
                    brigade,
                    crew,
                    munition
                  );
                }}
                onRecordStage={handleRecordStage}
                onAdjustStage={handleAdjustStage}
              />

              {/* Lower Split: ЛОГ БОЮ + СТРІЧКА ПОДІЙ on Main Screen */}
              <EventFeedAndCombatLog
                mission={displayMission}
                channels={channels}
                events={displayEvents}
                googleConnected={hasWorkspaceToken}
                googleSheetName={sheetConfig.spreadsheetName}
                unsyncedCount={unsyncedCount}
                lastExcelImportAt={lastExcelImportAt}
                canEditChannels={!isViewerReadOnly}
                canUseGoogleSheets={!isViewerReadOnly}
                canImportExcel={!isViewerReadOnly}
                canClearEvents={!isCloudMode || activeRole === 'admin'}
                onCycleChannel={handleCycleChannel}
                onOpenGoogleModal={() => setShowGoogleModal(true)}
                onOpenExcelModal={() => setShowExcelModal(true)}
                onClearEvents={handleClearEvents}
              />

              {/* Sorties Table directly accessible below */}
              <SortiesTable
                mission={displayMission}
                sorties={displaySorties}
                brigades={brigades}
                canImportExcel={!isViewerReadOnly}
                canSyncGoogle={!isViewerReadOnly}
                canDeleteSortie={canDeleteSortie}
                canEditSortie={canEditSortieRecord}
                onDeleteSortie={handleDeleteSortie}
                onEditSortie={handleOpenAdminEditSortie}
                onExportExcel={handleExportExcel}
                onOpenExcelImport={() => setShowExcelModal(true)}
                onSyncUnsyncedToSheets={() =>
                  !hasWorkspaceToken || !sheetConfig.spreadsheetId
                    ? setShowGoogleModal(true)
                    : handleAppendSortiesToSheets()
                }
                isSyncingSheets={isGoogleBusy}
                collapsible
                collapsed={homeRegistryCollapsed}
                onToggleCollapse={() => setHomeRegistryCollapsed((prev) => !prev)}
              />
            </div>
          )}

          {activeTab === 'registry' && (
            <SortiesTable
              mission={displayMission}
              sorties={displaySorties}
              brigades={brigades}
              canImportExcel={!isViewerReadOnly}
              canSyncGoogle={!isViewerReadOnly}
              canDeleteSortie={canDeleteSortie}
              canEditSortie={canEditSortieRecord}
              onDeleteSortie={handleDeleteSortie}
              onEditSortie={handleOpenAdminEditSortie}
              onExportExcel={handleExportExcel}
              onOpenExcelImport={() => setShowExcelModal(true)}
              onSyncUnsyncedToSheets={() =>
                !hasWorkspaceToken || !sheetConfig.spreadsheetId
                  ? setShowGoogleModal(true)
                  : handleAppendSortiesToSheets()
              }
              isSyncingSheets={isGoogleBusy}
            />
          )}

          {activeTab === 'events' && (
            <EventFeedAndCombatLog
              mission={displayMission}
              channels={channels}
              events={displayEvents}
              googleConnected={hasWorkspaceToken}
              googleSheetName={sheetConfig.spreadsheetName}
              unsyncedCount={unsyncedCount}
              lastExcelImportAt={lastExcelImportAt}
              canEditChannels={!isViewerReadOnly}
              canUseGoogleSheets={!isViewerReadOnly}
              canImportExcel={!isViewerReadOnly}
              canClearEvents={!isCloudMode || activeRole === 'admin'}
              onCycleChannel={handleCycleChannel}
              onOpenGoogleModal={() => setShowGoogleModal(true)}
              onOpenExcelModal={() => setShowExcelModal(true)}
              onClearEvents={handleClearEvents}
            />
          )}

          {activeTab === 'summary' && (
            <StatisticsDashboard
              mission={displayMission}
              sorties={displaySorties}
              events={displayEvents}
              channels={channels}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <ExcelImportModal
        isOpen={showExcelModal}
        mission={displayMission}
        onClose={() => setShowExcelModal(false)}
        onConfirmImport={handleConfirmExcelImport}
      />

      <GoogleSheetsModal
        isOpen={showGoogleModal}
        onClose={() => setShowGoogleModal(false)}
        user={user}
        hasToken={hasWorkspaceToken}
        isLoggingIn={isLoggingIn}
        spreadsheets={spreadsheets}
        selectedSpreadsheetId={sheetConfig.spreadsheetId}
        selectedSpreadsheetName={sheetConfig.spreadsheetName}
        sheetTabs={sheetTabs}
        selectedTab={sheetConfig.tabName}
        autoSyncEnabled={sheetConfig.autoSync}
        isBusy={isGoogleBusy}
        statusMessage={googleStatusMsg}
        errorMessage={googleErrorMsg}
        unsyncedCount={unsyncedCount}
        totalSortiesCount={sorties.length}
        onGoogleLogin={handleConnectGoogleWorkspace}
        onGoogleLogout={handleGoogleLogout}
        onRefreshFiles={() => refreshDriveFiles()}
        onSelectSpreadsheet={handleSelectSpreadsheet}
        onSelectTab={(tab) => {
          if (!requireWriteAccess()) return;
          const next = { ...sheetConfig, tabName: tab };
          setSheetConfig(next);
          pushWorkspacePatch({
            sheetConfig: {
              spreadsheetId: next.spreadsheetId,
              spreadsheetName: next.spreadsheetName,
              sheetTab: next.tabName,
              autoSync: next.autoSync,
            },
          });
        }}
        onCreateSpreadsheet={handleCreateSpreadsheet}
        onToggleAutoSync={(enabled) => {
          if (!requireWriteAccess()) return;
          const next = { ...sheetConfig, autoSync: enabled };
          setSheetConfig(next);
          pushWorkspacePatch({
            sheetConfig: {
              spreadsheetId: next.spreadsheetId,
              spreadsheetName: next.spreadsheetName,
              sheetTab: next.tabName,
              autoSync: next.autoSync,
            },
          });
        }}
        onAppendUnsynced={() => handleAppendSortiesToSheets()}
        onOverwriteAll={handleOverwriteSheet}
        onPullFromSheet={handlePullFromSheet}
      />

      <InstallerUpdaterModal
        isOpen={showInstallerModal}
        onClose={() => setShowInstallerModal(false)}
        appVersion={appVersion}
        updateFeedUrl={updateFeedUrl}
        onChangeUpdateFeedUrl={(url) => {
          const clean = url.trim();
          setUpdateFeedUrl(clean);
          if (isUsableUpdateFeedUrl(clean)) {
            window.desktopAPI?.setFeedUrl(clean);
          }
        }}
        updateStatus={updateStatus}
        onCheckForUpdates={handleCheckUpdates}
        onDownloadAvailableUpdate={() => window.desktopAPI?.downloadAvailableUpdate?.()}
        onInstallUpdate={() => window.desktopAPI?.installUpdate()}
        onInstallFromFile={
          window.desktopAPI?.installFromFile ? handleInstallUpdateFromFile : undefined
        }
        canInstallPwa={Boolean(deferredPwaPrompt)}
        onInstallPwa={handleInstallPwa}
        onLogSystemEvent={(title, details) =>
          appendEvent('система', title, details, 'success')
        }
      />

      <WorkspaceModal
        isOpen={showWorkspaceModal}
        onClose={() => setShowWorkspaceModal(false)}
        user={user}
        isLoggingIn={isLoggingIn}
        onGoogleLogin={handleGoogleLogin}
        onGoogleLogout={handleGoogleLogout}
        memberships={memberships}
        incomingInvites={incomingInvites}
        activeWorkspaceId={activeWorkspaceId}
        activeWorkspace={activeWorkspace}
        activeRole={activeRole}
        onSelectWorkspace={handleSelectWorkspace}
        onCreateWorkspace={handleCreateWorkspace}
        onAcceptInvite={handleAcceptInvite}
        onRedeemCode={handleRedeemCode}
        hasLocalDataToMigrate={newLocalSortiesCount > 0 || newLocalEventsCount > 0}
        onOpenMigrationModal={() => setShowMigrationModal(true)}
        chevronDataUrl={isCloudMode ? activeWorkspace?.chevronDataUrl ?? null : localChevron}
        canEditChevron={!isCloudMode || activeRole === 'admin'}
        onSaveChevron={handleSaveChevron}
        initialTab={workspaceModalTab}
        unitProfile={{
          name: isCloudMode && activeWorkspace ? activeWorkspace.name : localUnitProfile.name,
          code: isCloudMode && activeWorkspace ? activeWorkspace.code : localUnitProfile.code,
          description:
            isCloudMode && activeWorkspace
              ? activeWorkspace.description || ''
              : localUnitProfile.description,
          dutyOfficer,
        }}
        canEditUnitDetails={!isCloudMode || activeRole === 'admin'}
        canEditDutyOfficer={!isCloudMode || activeRole === 'admin' || activeRole === 'operator'}
        onSaveUnitProfile={handleSaveUnitProfile}
        sorties={sorties}
        events={events}
        brigades={brigades}
        crews={crews}
        munitions={munitions}
        initialEditSortieId={adminEditSortieId}
        onClearInitialEditSortie={() => setAdminEditSortieId(null)}
        onAdminUpdateSortie={handleAdminUpdateSortie}
        onAdminDeleteSortie={handleAdminDeleteSortie}
        onAdminUpdateEvent={handleAdminUpdateEvent}
        onAdminDeleteEvent={handleAdminDeleteEvent}
        onAdminClearEvents={handleAdminClearEvents}
        onAdminUpdateDictionaries={handleAdminUpdateDictionaries}
      />

      <LocalMigrationModal
        isOpen={showMigrationModal}
        workspaceName={activeWorkspace?.name || activeMembership?.workspaceName || 'Підрозділ'}
        workspaceHasExistingSorties={sorties.length > 0}
        snapshot={localBackupSnapshot}
        newSortiesCount={newLocalSortiesCount}
        newEventsCount={newLocalEventsCount}
        onConfirm={handleConfirmLocalMigration}
        onSkip={handleSkipLocalMigration}
      />

      {showHelpModal && (
        <div
          {...helpBackdropProps}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            ref={helpDialogRef}
            className="tactical-slate-panel rounded-md w-full max-w-xl p-4 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#323E4B] pb-2">
              <h3 className="text-sm font-semibold text-[#E8EFE4] uppercase">
                Інструкція оператора
              </h3>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="p-1 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-2 text-[#C2D0DD] leading-relaxed list-disc pl-4">
              <li>
                <strong>Фіксація часу занесення:</strong> кожен ручний запис, імпорт із Excel та
                подія автоматично отримують точну мітку часу занесення (ДД.ММ.РРРР, ГГ:ХХ:СС).
              </li>
              <li>
                <strong>Стрічка подій:</strong> відображається безпосередньо на головному екрані під
                панелями обліку з фільтрацією по вильотах, ураженнях, БК, імпорту та Google
                Таблицях.
              </li>
              <li>
                <strong>Імпорт / Експорт Excel:</strong> натисніть «Імпорт Excel», щоб завантажити
                файл .xlsx/.xls/.csv або скачати шаблон.
              </li>
              <li>
                <strong>База даних та вхід через Google:</strong> авторизуйтесь через «Увійти через
                Google», щоб працювати зі спільною хмарною базою Firestore підрозділу (без запиту
                зайвих прав до Google Таблиць). За потреби Google Таблиці можна додатково підключити
                у відповідному розділі меню.
              </li>
              <li>
                <strong>Файл встановлення з автооновленням:</strong> відкрийте «ПК-інсталятор» у
                верхній панелі, щоб завантажити готовий пакет збірки Windows NSIS (.exe) та
                налаштувати URL маніфесту <code className="font-mono-tabular">latest.yml</code>.
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
