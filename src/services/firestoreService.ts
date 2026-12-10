import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  Firestore,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, firebaseApp } from './googleAuth';
import {
  ChannelStatus,
  CrewOperationRow,
  EmailInviteRecord,
  EventLogEntry,
  InviteCodeRecord,
  LocalMigrationSnapshot,
  MissionConfig,
  SheetMetaConfig,
  SortieRecord,
  UserMembership,
  WorkspaceDocument,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface SyncMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

const DATABASE_ID = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
const PROJECT_ID = firebaseConfig.projectId;

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    firebaseApp,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    DATABASE_ID
  );
} catch {
  // Fallback if Firestore was already initialized in the current JS context
  dbInstance = DATABASE_ID
    ? getFirestore(firebaseApp, DATABASE_ID)
    : getFirestore(firebaseApp);
}

export const db = dbInstance;

// Startup connectivity verification (per Firebase skill guidelines)
let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client appears offline).');
    }
    // Permission denied on /test/connection is expected with default-deny rules and proves reachability.
  }
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.toLowerCase().includes('quota exceeded') || msg.toLowerCase().includes('resource-exhausted');
}

export function getQuotaErrorMessage(): string {
  const upgradeUrl = `https://console.firebase.google.com/project/${PROJECT_ID}/firestore/databases/${DATABASE_ID || '(default)'}/data?openUpgradeDialog=true`;
  return `Перевищено денну квоту безкоштовного тарифу Firestore. Квота оновиться завтра (опівночі за тихоокеанським часом). Керувати тарифом: ${upgradeUrl}`;
}

function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): string {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  const serialized = JSON.stringify(errInfo);
  console.error('Firestore Error: ', serialized);
  return serialized;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  throw new Error(logFirestoreError(error, operationType, path));
}

export function formatFirestoreErrorForUser(error: unknown): string {
  if (isQuotaExceededError(error)) {
    return getQuotaErrorMessage();
  }
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed?.error) {
      const lower = parsed.error.toLowerCase();
      if (lower.includes('permission') || lower.includes('insufficient')) {
        return 'Недостатньо прав доступу для цієї операції у поточному підрозділі.';
      }
      if (lower.includes('offline') || lower.includes('unavailable')) {
        return 'Немає з’єднання з сервером. Зміни збережено в локальному офлайн-кеші.';
      }
      return parsed.error;
    }
  } catch {
    // Plain message
  }
  return raw;
}

// ---------------------------------------------------------------------------
// Blueprint-aligned payload sanitization helpers
// ---------------------------------------------------------------------------
const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_OUTCOMES = new Set([
  'Ціль уражено',
  'Виліт триває',
  'Повернення БпЛА',
  'Втрата борту',
  'Зрив завдання',
]);
const VALID_SOURCES = new Set(['Ручний ввід', 'Excel імпорт', 'Google Таблиця']);
const VALID_EVENT_CATEGORIES = new Set([
  'екіпажі',
  'засіб',
  'відправлено',
  'влучання',
  'не влучання',
  'виліт',
  'ураження',
  'боєприпас',
  'тривога',
  'імпорт',
  'синхронізація',
  'система',
]);
const VALID_SEVERITIES = new Set(['normal', 'success', 'warning', 'alert']);

function clip(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

function clampNum(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1000000, Math.round(n * 100) / 100);
}

export function sanitizeDocId(raw: string, prefix = 'DOC'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned && VALID_ID_RE.test(cleaned)) return cleaned;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function generateSecureCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `KCS-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function generateWorkspaceId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `ws_${hex}`;
}

function sanitizeMission(m: MissionConfig): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: clip(m.id, 64),
    name: clip(m.name, 140),
    coordinates: clip(m.coordinates, 80),
    locked: Boolean(m.locked),
    inSector: typeof m.inSector === 'string' ? clip(m.inSector, 100) : '',
  };
  if (m.targetStatus) out.targetStatus = clip(m.targetStatus, 40);
  if (m.completedAt) out.completedAt = clip(m.completedAt, 40);
  if (m.activatedAt) out.activatedAt = clip(m.activatedAt, 40);
  return out;
}

const VALID_CHEVRON_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function sanitizeChevronDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 250000) return null;
  return VALID_CHEVRON_RE.test(trimmed) ? trimmed : null;
}

function sanitizeStringArray(arr: string[], maxItems: number, maxItemLen: number): string[] {
  return (Array.isArray(arr) ? arr : [])
    .map((v) => clip(v, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeChannels(channels: ChannelStatus[]): ChannelStatus[] {
  return (Array.isArray(channels) ? channels : []).slice(0, 20).map((c, idx) => ({
    id: sanitizeDocId(c.id || `ch_${idx}`, 'ch'),
    label: clip(c.label, 80, `Канал ${idx + 1}`),
    statusText: clip(c.statusText, 60, 'ОК'),
    state: c.state === 'warning' || c.state === 'alert' ? c.state : 'ok',
  }));
}

export function sanitizeOperationalRows(rows: unknown): CrewOperationRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 60).map((raw, idx) => {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<CrewOperationRow>;
    const outcome =
      typeof r.outcome === 'string' && VALID_OUTCOMES.has(r.outcome)
        ? r.outcome
        : 'Ціль уражено';
    const completedHits = clampNum(r.completedHits ?? r.completedSorties ?? 0);
    const completedSorties = clampNum(r.completedSorties ?? completedHits);
    return {
      id: clip(typeof r.id === 'string' ? r.id : `row-${idx + 1}`, 64, `row-${idx + 1}`),
      brigade: clip(typeof r.brigade === 'string' ? r.brigade : '', 100),
      crew: clip(typeof r.crew === 'string' ? r.crew : '', 100),
      declaredSorties: clampNum(r.declaredSorties),
      declaredAmmo: clampNum(r.declaredAmmo),
      dispatchedSorties: clampNum(r.dispatchedSorties),
      dispatchedAmmo: clampNum(r.dispatchedAmmo),
      completedSorties,
      completedHits,
      missedHits: clampNum(r.missedHits),
      munition: clip(typeof r.munition === 'string' ? r.munition : '', 100),
      outcome,
      sector: clip(typeof r.sector === 'string' ? r.sector : '', 80),
      notes: clip(typeof r.notes === 'string' ? r.notes : '', 300),
      sortieTime: clip(typeof r.sortieTime === 'string' ? r.sortieTime : '', 40),
    };
  });
}

function sanitizeSheetConfig(sc?: SheetMetaConfig): Record<string, unknown> | undefined {
  if (!sc) return undefined;
  return {
    spreadsheetId: sc.spreadsheetId ? clip(sc.spreadsheetId, 128) : null,
    spreadsheetName: sc.spreadsheetName ? clip(sc.spreadsheetName, 160) : null,
    sheetTab: clip(sc.sheetTab, 100, 'Облік вильотів'),
    autoSync: Boolean(sc.autoSync),
  };
}

function buildSortiePayload(
  record: SortieRecord,
  docId: string,
  userUid: string,
  isCreate: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: docId,
    entryTimestamp: clip(record.entryTimestamp, 40, new Date().toISOString()),
    entryTimeFormatted: clip(record.entryTimeFormatted, 40),
    sortieTime: clip(record.sortieTime, 40),
    brigade: clip(record.brigade, 100),
    crew: clip(record.crew, 100),
    munition: clip(record.munition, 100),
    dispatchedSorties: clampNum(record.dispatchedSorties),
    dispatchedAmmo: clampNum(record.dispatchedAmmo),
    completedSorties: clampNum(record.completedSorties),
    completedHits: clampNum(record.completedHits),
    missedHits: clampNum(record.missedHits ?? 0),
    outcome: VALID_OUTCOMES.has(record.outcome) ? record.outcome : 'Виліт триває',
    sector: clip(record.sector, 80),
    notes: clip(record.notes, 600),
    source: VALID_SOURCES.has(record.source) ? record.source : 'Ручний ввід',
    syncedToSheets: Boolean(record.syncedToSheets),
    updatedByUid: userUid,
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    if (record.missionId) payload.missionId = clip(record.missionId, 64);
    if (record.missionName) payload.missionName = clip(record.missionName, 140);
    if (record.inSector) payload.inSector = clip(record.inSector, 100);
    if (record.sheetsRowSyncedAt) payload.sheetsRowSyncedAt = clip(record.sheetsRowSyncedAt, 40);
    if (record.hasCorrection !== undefined) payload.hasCorrection = Boolean(record.hasCorrection);
    if (record.lastCorrectionNote) payload.lastCorrectionNote = clip(record.lastCorrectionNote, 300);
    payload.createdByUid = userUid;
    payload.createdAt = serverTimestamp();
  } else {
    payload.missionId = clip(record.missionId || '', 64);
    payload.missionName = clip(record.missionName || '', 140);
    payload.inSector = clip(record.inSector || '', 100);
    if (record.sheetsRowSyncedAt !== undefined) {
      payload.sheetsRowSyncedAt = clip(record.sheetsRowSyncedAt, 40);
    }
    if (record.hasCorrection !== undefined) {
      payload.hasCorrection = Boolean(record.hasCorrection);
    }
    if (record.lastCorrectionNote !== undefined) {
      payload.lastCorrectionNote = clip(record.lastCorrectionNote, 300);
    }
  }

  return payload;
}

function buildEventPayload(
  entry: EventLogEntry,
  docId: string,
  userUid: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: docId,
    timestamp: clip(entry.timestamp, 40, new Date().toISOString()),
    timeFormatted: clip(entry.timeFormatted, 24),
    dateFormatted: clip(entry.dateFormatted, 24),
    category: VALID_EVENT_CATEGORIES.has(entry.category) ? entry.category : 'система',
    title: clip(entry.title, 140, 'Подія'),
    details: clip(entry.details, 600),
    severity: VALID_SEVERITIES.has(entry.severity) ? entry.severity : 'normal',
    createdByUid: userUid,
    createdAt: serverTimestamp(),
  };

  if (entry.brigade) payload.brigade = clip(entry.brigade, 100);
  if (entry.crew) payload.crew = clip(entry.crew, 100);
  if (entry.munition) payload.munition = clip(entry.munition, 100);
  if (entry.missionId) payload.missionId = clip(entry.missionId, 64);
  if (entry.missionName) payload.missionName = clip(entry.missionName, 140);
  if (entry.coordinates) payload.coordinates = clip(entry.coordinates, 80);

  return payload;
}

function tsToMs(val: unknown): number | undefined {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(val);
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// User Profile & Memberships
// ---------------------------------------------------------------------------
export async function upsertUserProfile(user: User, lastWorkspaceId?: string): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email: clip((user.email || '').toLowerCase(), 254),
      displayName: clip(user.displayName || user.email || 'Користувач', 120),
      updatedAt: serverTimestamp(),
    };
    if (lastWorkspaceId !== undefined) {
      payload.lastWorkspaceId = clip(lastWorkspaceId, 128);
    }
    await setDoc(doc(db, 'users', user.uid), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getUserLastWorkspaceId(uid: string): Promise<string | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const val = snap.data()?.lastWorkspaceId;
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function subscribeUserMemberships(
  uid: string,
  onData: (items: UserMembership[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/memberships`;
  const q = query(collection(db, path), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows: UserMembership[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          workspaceId: String(data.workspaceId || d.id),
          workspaceName: String(data.workspaceName || 'Підрозділ'),
          workspaceCode: String(data.workspaceCode || 'UNIT'),
          role: (data.role as WorkspaceRole) || 'viewer',
          joinedAtMs: tsToMs(data.joinedAt),
        };
      });
      rows.sort((a, b) => (b.joinedAtMs || 0) - (a.joinedAtMs || 0));
      onData(rows);
    },
    (err) => {
      const serialized = logFirestoreError(err, OperationType.LIST, path);
      onError?.(new Error(serialized));
    }
  );
}

export function subscribeIncomingEmailInvites(
  email: string,
  onData: (items: EmailInviteRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const normalized = email.trim().toLowerCase();
  const path = 'emailInvites';
  // Single equality filter avoids requiring a composite index; pending + expiry filtered client-side
  const q = query(
    collection(db, path),
    where('email', '==', normalized),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const rows: EmailInviteRecord[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            workspaceId: String(data.workspaceId || ''),
            workspaceName: String(data.workspaceName || ''),
            workspaceCode: String(data.workspaceCode || ''),
            email: String(data.email || ''),
            role: (data.role as WorkspaceRole) || 'operator',
            status: data.status as 'pending' | 'accepted' | 'revoked',
            createdBy: String(data.createdBy || ''),
            expiresAtMs: tsToMs(data.expiresAt) || 0,
            createdAtMs: tsToMs(data.createdAt),
          };
        })
        .filter((inv) => inv.status === 'pending' && inv.expiresAtMs > now);
      onData(rows);
    },
    (err) => {
      const serialized = logFirestoreError(err, OperationType.LIST, path);
      onError?.(new Error(serialized));
    }
  );
}

// ---------------------------------------------------------------------------
// Workspace CRUD & Live Subscription
// ---------------------------------------------------------------------------
export async function createWorkspace(
  user: User,
  params: {
    name: string;
    code: string;
    description?: string;
    initialMission: MissionConfig;
    initialBrigades: string[];
    initialCrews: string[];
    initialMunitions: string[];
    initialChannels: ChannelStatus[];
    dutyOfficer: string;
  }
): Promise<string> {
  const name = clip(params.name, 100);
  const code = clip(params.code, 32).toUpperCase();
  if (name.length < 2) {
    throw new Error('Назва підрозділу має містити щонайменше 2 символи.');
  }
  if (!code) {
    throw new Error('Вкажіть короткий код або позивний підрозділу.');
  }

  const wsId = generateWorkspaceId();
  const path = `workspaces/${wsId}`;
  try {
    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    const wsPayload: Record<string, unknown> = {
      name,
      code,
      createdBy: user.uid,
      createdAt: nowTs,
      updatedAt: nowTs,
      dutyOfficer: clip(params.dutyOfficer || user.displayName || 'Черговий', 80),
      mission: sanitizeMission(params.initialMission),
      brigades: sanitizeStringArray(params.initialBrigades, 100, 100),
      crews: sanitizeStringArray(params.initialCrews, 200, 100),
      munitions: sanitizeStringArray(params.initialMunitions, 100, 100),
      channels: sanitizeChannels(params.initialChannels),
    };
    const desc = clip(params.description || '', 300);
    if (desc) wsPayload.description = desc;

    batch.set(doc(db, 'workspaces', wsId), wsPayload);

    batch.set(doc(db, 'workspaces', wsId, 'members', user.uid), {
      uid: user.uid,
      email: clip((user.email || '').toLowerCase(), 254),
      displayName: clip(user.displayName || user.email || 'Адміністратор', 120),
      role: 'admin',
      joinedAt: nowTs,
      inviteType: 'creator',
    });

    batch.set(doc(db, 'users', user.uid, 'memberships', wsId), {
      workspaceId: wsId,
      workspaceName: name,
      workspaceCode: code,
      role: 'admin',
      joinedAt: nowTs,
    });

    batch.set(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: clip((user.email || '').toLowerCase(), 254),
        displayName: clip(user.displayName || user.email || 'Користувач', 120),
        lastWorkspaceId: wsId,
        updatedAt: nowTs,
      },
      { merge: true }
    );

    await batch.commit();
    return wsId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeWorkspace(
  workspaceId: string,
  onData: (ws: WorkspaceDocument | null, meta: SyncMeta) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId),
    { includeMetadataChanges: true },
    (snap) => {
      const meta: SyncMeta = {
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      };
      if (!snap.exists()) {
        onData(null, meta);
        return;
      }
      const d = snap.data();
      onData(
        {
          id: snap.id,
          name: String(d.name || 'Підрозділ'),
          code: String(d.code || 'UNIT'),
          description: typeof d.description === 'string' ? d.description : undefined,
          chevronDataUrl: typeof d.chevronDataUrl === 'string' ? d.chevronDataUrl : null,
          createdBy: String(d.createdBy || ''),
          dutyOfficer: String(d.dutyOfficer || 'Оператор'),
          mission: d.mission as MissionConfig,
          brigades: Array.isArray(d.brigades) ? d.brigades : [],
          crews: Array.isArray(d.crews) ? d.crews : [],
          munitions: Array.isArray(d.munitions) ? d.munitions : [],
          channels: Array.isArray(d.channels) ? d.channels : [],
          operationalRows: Array.isArray(d.operationalRows)
            ? sanitizeOperationalRows(d.operationalRows)
            : undefined,
          sheetConfig: d.sheetConfig as SheetMetaConfig | undefined,
        },
        meta
      );
    },
    (err) => {
      const serialized = logFirestoreError(err, OperationType.GET, path);
      onError?.(new Error(serialized));
    }
  );
}

export async function updateWorkspaceFields(
  workspaceId: string,
  patch: Partial<{
    name: string;
    code: string;
    description: string;
    chevronDataUrl: string | null;
    dutyOfficer: string;
    mission: MissionConfig;
    brigades: string[];
    crews: string[];
    munitions: string[];
    channels: ChannelStatus[];
    operationalRows: CrewOperationRow[];
    sheetConfig: SheetMetaConfig;
  }>
): Promise<void> {
  const path = `workspaces/${workspaceId}`;
  const update: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.name !== undefined) update.name = clip(patch.name, 100);
  if (patch.code !== undefined) update.code = clip(patch.code, 32).toUpperCase();
  if (patch.description !== undefined) update.description = clip(patch.description, 300);
  if (patch.chevronDataUrl !== undefined) {
    update.chevronDataUrl =
      patch.chevronDataUrl === null ? null : sanitizeChevronDataUrl(patch.chevronDataUrl);
  }
  if (patch.dutyOfficer !== undefined) update.dutyOfficer = clip(patch.dutyOfficer, 80);
  if (patch.mission !== undefined) update.mission = sanitizeMission(patch.mission);
  if (patch.brigades !== undefined) update.brigades = sanitizeStringArray(patch.brigades, 100, 100);
  if (patch.crews !== undefined) update.crews = sanitizeStringArray(patch.crews, 200, 100);
  if (patch.munitions !== undefined) update.munitions = sanitizeStringArray(patch.munitions, 100, 100);
  if (patch.channels !== undefined) update.channels = sanitizeChannels(patch.channels);
  if (patch.operationalRows !== undefined) {
    update.operationalRows = sanitizeOperationalRows(patch.operationalRows);
  }
  if (patch.sheetConfig !== undefined) update.sheetConfig = sanitizeSheetConfig(patch.sheetConfig);

  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), update);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceProfile(
  workspaceId: string,
  callerUid: string | null,
  patch: Partial<{
    name: string;
    code: string;
    description: string;
    dutyOfficer: string;
  }>
): Promise<void> {
  await updateWorkspaceFields(workspaceId, patch);
  if (callerUid && (patch.name !== undefined || patch.code !== undefined)) {
    const memUpdate: Record<string, unknown> = {};
    if (patch.name !== undefined) memUpdate.workspaceName = clip(patch.name, 100);
    if (patch.code !== undefined) memUpdate.workspaceCode = clip(patch.code, 32).toUpperCase();
    try {
      await updateDoc(doc(db, 'users', callerUid, 'memberships', workspaceId), memUpdate);
    } catch {
      // Best-effort sync of user's own membership label; authoritative workspace doc is already saved.
    }
  }
}

// ---------------------------------------------------------------------------
// Members & RBAC
// ---------------------------------------------------------------------------
export function subscribeWorkspaceMembers(
  workspaceId: string,
  onData: (members: WorkspaceMember[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/members`;
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const roleOrder: Record<WorkspaceRole, number> = { admin: 0, operator: 1, viewer: 2 };
      const rows: WorkspaceMember[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || data.email || d.id),
          role: (data.role as WorkspaceRole) || 'viewer',
          inviteType: data.inviteType || 'admin',
          invitedBy: data.invitedBy,
          inviteRef: data.inviteRef,
          joinedAtMs: tsToMs(data.joinedAt),
        };
      });
      rows.sort(
        (a, b) => roleOrder[a.role] - roleOrder[b.role] || a.displayName.localeCompare(b.displayName)
      );
      onData(rows);
    },
    (err) => {
      const serialized = logFirestoreError(err, OperationType.LIST, path);
      onError?.(new Error(serialized));
    }
  );
}

export async function updateMemberRole(
  workspaceId: string,
  workspaceName: string,
  workspaceCode: string,
  targetUid: string,
  newRole: WorkspaceRole
): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', workspaceId, 'members', targetUid), { role: newRole });
    batch.update(doc(db, 'users', targetUid, 'memberships', workspaceId), {
      workspaceName: clip(workspaceName, 100),
      workspaceCode: clip(workspaceCode, 32),
      role: newRole,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(
  workspaceId: string,
  targetUid: string
): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'workspaces', workspaceId, 'members', targetUid));
    batch.delete(doc(db, 'users', targetUid, 'memberships', workspaceId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Email Invitations
// ---------------------------------------------------------------------------
export function subscribeWorkspaceEmailInvites(
  workspaceId: string,
  onData: (items: EmailInviteRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'emailInvites'),
    where('workspaceId', '==', workspaceId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: EmailInviteRecord[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            workspaceId: String(data.workspaceId || ''),
            workspaceName: String(data.workspaceName || ''),
            workspaceCode: String(data.workspaceCode || ''),
            email: String(data.email || ''),
            role: (data.role as WorkspaceRole) || 'operator',
            status: data.status as 'pending' | 'accepted' | 'revoked',
            createdBy: String(data.createdBy || ''),
            expiresAtMs: tsToMs(data.expiresAt) || 0,
            createdAtMs: tsToMs(data.createdAt),
          };
        })
        .filter((inv) => inv.status === 'pending')
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(rows);
    },
    (err) => {
      console.error('Workspace emailInvites subscription error:', err);
    }
  );
}

export async function createEmailInvite(
  user: User,
  workspace: { id: string; name: string; code: string },
  rawEmail: string,
  role: WorkspaceRole,
  expiresInDays = 7
): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Введіть коректну адресу електронної пошти.');
  }
  const inviteId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `emailInvites/${inviteId}`;
  try {
    const expiresAt = Timestamp.fromMillis(Date.now() + expiresInDays * 24 * 3600 * 1000);
    await setDoc(doc(db, 'emailInvites', inviteId), {
      workspaceId: workspace.id,
      workspaceName: clip(workspace.name, 100),
      workspaceCode: clip(workspace.code, 32),
      email: clip(email, 254),
      role,
      status: 'pending',
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      expiresAt,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function revokeEmailInvite(inviteId: string): Promise<void> {
  const path = `emailInvites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'emailInvites', inviteId), { status: 'revoked' });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function acceptEmailInvite(user: User, invite: EmailInviteRecord): Promise<string> {
  const path = `emailInvites/${invite.id}`;
  try {
    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.set(doc(db, 'workspaces', invite.workspaceId, 'members', user.uid), {
      uid: user.uid,
      email: clip((user.email || '').toLowerCase(), 254),
      displayName: clip(user.displayName || user.email || 'Учасник', 120),
      role: invite.role,
      joinedAt: nowTs,
      invitedBy: invite.createdBy,
      inviteType: 'email',
      inviteRef: invite.id,
    });

    batch.set(doc(db, 'users', user.uid, 'memberships', invite.workspaceId), {
      workspaceId: invite.workspaceId,
      workspaceName: clip(invite.workspaceName, 100),
      workspaceCode: clip(invite.workspaceCode, 32),
      role: invite.role,
      joinedAt: nowTs,
    });

    batch.update(doc(db, 'emailInvites', invite.id), {
      status: 'accepted',
      acceptedByUid: user.uid,
      acceptedAt: nowTs,
    });

    batch.set(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: clip((user.email || '').toLowerCase(), 254),
        displayName: clip(user.displayName || user.email || 'Користувач', 120),
        lastWorkspaceId: invite.workspaceId,
        updatedAt: nowTs,
      },
      { merge: true }
    );

    await batch.commit();
    return invite.workspaceId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Join Invite Codes
// ---------------------------------------------------------------------------
export function subscribeWorkspaceInviteCodes(
  workspaceId: string,
  onData: (items: InviteCodeRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'inviteCodes'),
    where('workspaceId', '==', workspaceId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: InviteCodeRecord[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            code: d.id,
            workspaceId: String(data.workspaceId || ''),
            workspaceName: String(data.workspaceName || ''),
            workspaceCode: String(data.workspaceCode || ''),
            role: (data.role as WorkspaceRole) || 'operator',
            active: Boolean(data.active),
            maxUses: Number(data.maxUses || 1),
            usedCount: Number(data.usedCount || 0),
            createdBy: String(data.createdBy || ''),
            expiresAtMs: tsToMs(data.expiresAt) || 0,
            createdAtMs: tsToMs(data.createdAt),
          };
        })
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(rows);
    },
    (err) => {
      console.error('Workspace inviteCodes subscription error:', err);
    }
  );
}

export async function createInviteCode(
  user: User,
  workspace: { id: string; name: string; code: string },
  role: WorkspaceRole,
  maxUses = 5,
  expiresInHours = 72
): Promise<string> {
  const code = generateSecureCode();
  const safeMaxUses = Math.max(1, Math.min(500, Math.round(maxUses)));
  const path = `inviteCodes/${code}`;
  try {
    const expiresAt = Timestamp.fromMillis(Date.now() + expiresInHours * 3600 * 1000);
    await setDoc(doc(db, 'inviteCodes', code), {
      code,
      workspaceId: workspace.id,
      workspaceName: clip(workspace.name, 100),
      workspaceCode: clip(workspace.code, 32),
      role,
      active: true,
      maxUses: safeMaxUses,
      usedCount: 0,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      expiresAt,
    });
    return code;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleInviteCode(code: string, active: boolean): Promise<void> {
  const path = `inviteCodes/${code}`;
  try {
    await updateDoc(doc(db, 'inviteCodes', code), { active });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteInviteCode(code: string): Promise<void> {
  const path = `inviteCodes/${code}`;
  try {
    await deleteDoc(doc(db, 'inviteCodes', code));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function redeemInviteCode(
  user: User,
  rawCode: string
): Promise<{ workspaceId: string; workspaceName: string; role: WorkspaceRole }> {
  const code = rawCode.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9-]{6,32}$/.test(code)) {
    throw new Error('Невірний формат коду запрошення (приклад: KCS-7K4M-9P2X).');
  }

  const codeRef = doc(db, 'inviteCodes', code);
  const codeSnap = await getDoc(codeRef);
  if (!codeSnap.exists()) {
    throw new Error('Код запрошення не знайдено. Перевірте правильність введення.');
  }
  const data = codeSnap.data();
  const expiresAtMs = tsToMs(data.expiresAt) || 0;
  if (!data.active) {
    throw new Error('Цей код запрошення деактивовано адміністратором.');
  }
  if (expiresAtMs <= Date.now()) {
    throw new Error('Термін дії цього коду запрошення минув.');
  }
  if (Number(data.usedCount || 0) >= Number(data.maxUses || 1)) {
    throw new Error('Ліміт використань цього коду запрошення вичерпано.');
  }

  const workspaceId = String(data.workspaceId);
  const workspaceName = String(data.workspaceName || 'Підрозділ');
  const workspaceCode = String(data.workspaceCode || 'UNIT');
  const role = (data.role as WorkspaceRole) || 'operator';

  // If user is already a member, do not burn a code use
  const existingMemSnap = await getDoc(doc(db, 'users', user.uid, 'memberships', workspaceId));
  if (existingMemSnap.exists()) {
    return { workspaceId, workspaceName, role: existingMemSnap.data().role as WorkspaceRole };
  }

  const path = `inviteCodes/${code}`;
  try {
    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.set(doc(db, 'workspaces', workspaceId, 'members', user.uid), {
      uid: user.uid,
      email: clip((user.email || '').toLowerCase(), 254),
      displayName: clip(user.displayName || user.email || 'Учасник', 120),
      role,
      joinedAt: nowTs,
      invitedBy: String(data.createdBy || ''),
      inviteType: 'code',
      inviteRef: code,
    });

    batch.set(doc(db, 'users', user.uid, 'memberships', workspaceId), {
      workspaceId,
      workspaceName: clip(workspaceName, 100),
      workspaceCode: clip(workspaceCode, 32),
      role,
      joinedAt: nowTs,
    });

    batch.update(codeRef, {
      usedCount: increment(1),
    });

    batch.set(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: clip((user.email || '').toLowerCase(), 254),
        displayName: clip(user.displayName || user.email || 'Користувач', 120),
        lastWorkspaceId: workspaceId,
        updatedAt: nowTs,
      },
      { merge: true }
    );

    await batch.commit();
    return { workspaceId, workspaceName, role };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Sorties Subcollection
// ---------------------------------------------------------------------------
export function subscribeSorties(
  workspaceId: string,
  maxDocs: number,
  onData: (rows: SortieRecord[], meta: SyncMeta) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/sorties`;
  const q = query(collection(db, path), orderBy('entryTimestamp', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const meta: SyncMeta = {
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      };
      const rows: SortieRecord[] = snap.docs.map((d) => {
        const s = d.data();
        return {
          id: String(s.id || d.id),
          missionId: s.missionId,
          missionName: s.missionName,
          entryTimestamp: String(s.entryTimestamp || ''),
          entryTimeFormatted: String(s.entryTimeFormatted || ''),
          sortieTime: String(s.sortieTime || ''),
          brigade: String(s.brigade || ''),
          crew: String(s.crew || ''),
          munition: String(s.munition || ''),
          dispatchedSorties: Number(s.dispatchedSorties || 0),
          dispatchedAmmo: Number(s.dispatchedAmmo || 0),
          completedSorties: Number(s.completedSorties || 0),
          completedHits: Number(s.completedHits || 0),
          missedHits: Number(s.missedHits || 0),
          outcome: s.outcome,
          sector: String(s.sector || ''),
          inSector: typeof s.inSector === 'string' && s.inSector.trim() ? s.inSector.trim() : undefined,
          notes: String(s.notes || ''),
          source: s.source,
          syncedToSheets: Boolean(s.syncedToSheets),
          sheetsRowSyncedAt: s.sheetsRowSyncedAt,
          hasCorrection: Boolean(s.hasCorrection),
          lastCorrectionNote: typeof s.lastCorrectionNote === 'string' ? s.lastCorrectionNote : undefined,
        };
      });
      onData(rows, meta);
    },
    (err) => {
      const serialized = logFirestoreError(err, OperationType.LIST, path);
      onError?.(new Error(serialized));
    }
  );
}

export async function createSortieDoc(
  workspaceId: string,
  userUid: string,
  record: SortieRecord
): Promise<string> {
  const docId = sanitizeDocId(record.id, 'SRT');
  const path = `workspaces/${workspaceId}/sorties/${docId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'sorties', docId), buildSortiePayload(record, docId, userUid, true));
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSortieDoc(
  workspaceId: string,
  userUid: string,
  record: SortieRecord
): Promise<void> {
  const docId = sanitizeDocId(record.id, 'SRT');
  const path = `workspaces/${workspaceId}/sorties/${docId}`;
  try {
    const payload = buildSortiePayload(record, docId, userUid, false);
    // Keep immutable keys out of affectedKeys
    delete payload.id;
    delete payload.entryTimestamp;
    delete payload.entryTimeFormatted;
    await updateDoc(doc(db, 'workspaces', workspaceId, 'sorties', docId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSortieDoc(workspaceId: string, sortieId: string): Promise<void> {
  const docId = sanitizeDocId(sortieId, 'SRT');
  const path = `workspaces/${workspaceId}/sorties/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'sorties', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function markSortiesSyncedDocs(
  workspaceId: string,
  userUid: string,
  sortieIds: string[],
  syncedAt: string
): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < sortieIds.length; i += CHUNK) {
    const slice = sortieIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((rawId) => {
      const docId = sanitizeDocId(rawId, 'SRT');
      batch.update(doc(db, 'workspaces', workspaceId, 'sorties', docId), {
        syncedToSheets: true,
        sheetsRowSyncedAt: clip(syncedAt, 40),
        updatedByUid: userUid,
        updatedAt: serverTimestamp(),
      });
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${workspaceId}/sorties`);
    }
  }
}

export async function batchCreateSortiesDocs(
  workspaceId: string,
  userUid: string,
  records: SortieRecord[]
): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < records.length; i += CHUNK) {
    const slice = records.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((rec) => {
      const docId = sanitizeDocId(rec.id, 'SRT');
      batch.set(
        doc(db, 'workspaces', workspaceId, 'sorties', docId),
        buildSortiePayload(rec, docId, userUid, true)
      );
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}/sorties`);
    }
  }
}

export async function countLegacyDeclaredSorties(
  workspaceId: string
): Promise<{ legacyCount: number; totalScanned: number }> {
  const path = `workspaces/${workspaceId}/sorties`;
  try {
    const snap = await getDocs(collection(db, path));
    let legacyCount = 0;
    snap.forEach((d) => {
      const data = d.data();
      if ('declaredSorties' in data || 'declaredAmmo' in data) {
        legacyCount += 1;
      }
    });
    return { legacyCount, totalScanned: snap.size };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function cleanupLegacyDeclaredFields(
  workspaceId: string,
  userUid: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ cleaned: number; totalScanned: number }> {
  const path = `workspaces/${workspaceId}/sorties`;
  try {
    const snap = await getDocs(collection(db, path));
    const targets: Array<{ id: string; hasSorties: boolean; hasAmmo: boolean }> = [];
    snap.forEach((d) => {
      const data = d.data();
      const hasSorties = 'declaredSorties' in data;
      const hasAmmo = 'declaredAmmo' in data;
      if (hasSorties || hasAmmo) {
        targets.push({ id: d.id, hasSorties, hasAmmo });
      }
    });

    if (targets.length === 0) {
      onProgress?.(0, 0);
      return { cleaned: 0, totalScanned: snap.size };
    }

    const CHUNK = 400;
    let done = 0;
    for (let i = 0; i < targets.length; i += CHUNK) {
      const slice = targets.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((t) => {
        const patch: Record<string, unknown> = {
          updatedByUid: userUid,
          updatedAt: serverTimestamp(),
        };
        if (t.hasSorties) patch.declaredSorties = deleteField();
        if (t.hasAmmo) patch.declaredAmmo = deleteField();
        batch.update(doc(db, 'workspaces', workspaceId, 'sorties', t.id), patch);
      });
      await batch.commit();
      done += slice.length;
      onProgress?.(done, targets.length);
    }

    return { cleaned: targets.length, totalScanned: snap.size };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Events Subcollection
// ---------------------------------------------------------------------------
export function subscribeEvents(
  workspaceId: string,
  maxDocs: number,
  onData: (rows: EventLogEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/events`;
  const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      const rows: EventLogEntry[] = snap.docs.map((d) => {
        const e = d.data();
        return {
          id: String(e.id || d.id),
          timestamp: String(e.timestamp || ''),
          timeFormatted: String(e.timeFormatted || ''),
          dateFormatted: String(e.dateFormatted || ''),
          category: e.category,
          title: String(e.title || ''),
          details: String(e.details || ''),
          brigade: e.brigade,
          crew: e.crew,
          munition: e.munition,
          missionId: e.missionId,
          missionName: e.missionName,
          coordinates: e.coordinates,
          severity: e.severity || 'normal',
        };
      });
      onData(rows);
    },
    (err) => {
      const serialized = logFirestoreError(err, OperationType.LIST, path);
      onError?.(new Error(serialized));
    }
  );
}

export async function createEventDoc(
  workspaceId: string,
  userUid: string,
  entry: EventLogEntry
): Promise<void> {
  const docId = sanitizeDocId(entry.id, 'EV');
  const path = `workspaces/${workspaceId}/events/${docId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'events', docId), buildEventPayload(entry, docId, userUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateEventDoc(
  workspaceId: string,
  entry: EventLogEntry
): Promise<void> {
  const docId = sanitizeDocId(entry.id, 'EV');
  const path = `workspaces/${workspaceId}/events/${docId}`;
  try {
    const payload: Record<string, unknown> = {
      category: VALID_EVENT_CATEGORIES.has(entry.category) ? entry.category : 'система',
      title: clip(entry.title, 140, 'Подія'),
      details: clip(entry.details, 600),
      severity: VALID_SEVERITIES.has(entry.severity) ? entry.severity : 'normal',
      brigade: clip(entry.brigade || '', 100),
      crew: clip(entry.crew || '', 100),
      munition: clip(entry.munition || '', 100),
      missionId: clip(entry.missionId || '', 64),
      missionName: clip(entry.missionName || '', 140),
      coordinates: clip(entry.coordinates || '', 80),
    };
    await updateDoc(doc(db, 'workspaces', workspaceId, 'events', docId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteEventDoc(workspaceId: string, eventId: string): Promise<void> {
  const docId = sanitizeDocId(eventId, 'EV');
  const path = `workspaces/${workspaceId}/events/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'events', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearEventsDocs(workspaceId: string, eventIds: string[]): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < eventIds.length; i += CHUNK) {
    const slice = eventIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((rawId) => {
      const docId = sanitizeDocId(rawId, 'EV');
      batch.delete(doc(db, 'workspaces', workspaceId, 'events', docId));
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `workspaces/${workspaceId}/events`);
    }
  }
}

// ---------------------------------------------------------------------------
// One-time Local Data Migration
// ---------------------------------------------------------------------------
export async function migrateLocalDataToWorkspace(
  workspaceId: string,
  userUid: string,
  snapshot: LocalMigrationSnapshot,
  existingSortieIds: Set<string>,
  existingEventIds: Set<string>,
  options: { includeMissionAndDictionaries: boolean },
  onProgress?: (done: number, total: number) => void
): Promise<{ importedSorties: number; importedEvents: number }> {
  const newSorties = snapshot.sorties.filter((s) => !existingSortieIds.has(sanitizeDocId(s.id, 'SRT')));
  const newEvents = snapshot.events.filter((e) => !existingEventIds.has(sanitizeDocId(e.id, 'EV')));
  const total = newSorties.length + newEvents.length + (options.includeMissionAndDictionaries ? 1 : 0);
  let done = 0;

  if (options.includeMissionAndDictionaries) {
    await updateWorkspaceFields(workspaceId, {
      mission: snapshot.mission,
      brigades: snapshot.brigades,
      crews: snapshot.crews,
      munitions: snapshot.munitions,
      channels: snapshot.channels,
      dutyOfficer: snapshot.dutyOfficer,
    });
    done += 1;
    onProgress?.(done, total);
  }

  const CHUNK = 350;
  for (let i = 0; i < newSorties.length; i += CHUNK) {
    const slice = newSorties.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((rec) => {
      const docId = sanitizeDocId(rec.id, 'SRT');
      batch.set(
        doc(db, 'workspaces', workspaceId, 'sorties', docId),
        buildSortiePayload(rec, docId, userUid, true)
      );
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}/sorties`);
    }
    done += slice.length;
    onProgress?.(done, total);
  }

  for (let i = 0; i < newEvents.length; i += CHUNK) {
    const slice = newEvents.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((ev) => {
      const docId = sanitizeDocId(ev.id, 'EV');
      batch.set(
        doc(db, 'workspaces', workspaceId, 'events', docId),
        buildEventPayload(ev, docId, userUid)
      );
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}/events`);
    }
    done += slice.length;
    onProgress?.(done, total);
  }

  return {
    importedSorties: newSorties.length,
    importedEvents: newEvents.length,
  };
}
