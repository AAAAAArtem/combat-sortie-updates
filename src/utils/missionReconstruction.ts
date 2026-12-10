import {
  CrewOperationRow,
  EventLogEntry,
  MissionConfig,
  ReconstructedMissionProfile,
  SortieOutcome,
  SortieRecord,
  TargetStatus,
} from '../types';
import { formatDateTimeUa } from './time';

const KNOWN_TARGET_STATUSES: ReadonlySet<TargetStatus> = new Set<TargetStatus>([
  'Активна',
  'Ціль знищено',
  'Ціль пошкоджено',
  'Ціль подавлено',
  'Ціль не уражено',
  'Потребує дорозвідки',
  'Місію скасовано',
]);

const OPERATIONAL_EVENT_CATEGORIES = new Set<EventLogEntry['category']>([
  'екіпажі',
  'засіб',
  'відправлено',
  'влучання',
  'не влучання',
]);

export function normalizeMissionId(raw: string | null | undefined): string {
  return (raw || '').trim().toUpperCase();
}

function parseCompletionStatusFromTitle(title: string): TargetStatus | null {
  const match = title.match(/завершено:\s*(.+)$/i);
  if (!match) return null;
  const candidate = match[1].trim() as TargetStatus;
  if (KNOWN_TARGET_STATUSES.has(candidate)) return candidate;
  return 'Ціль знищено';
}

function parseInSectorFromDetails(details: string): string | null {
  const match = details.match(/В смузі:\s*([^·]+)/i);
  if (!match) return null;
  const value = match[1].trim();
  if (!value || value.toLowerCase() === 'не вказано') return '';
  return value;
}

function makeFallbackBlankRow(brigade: string, coordinates: string): CrewOperationRow {
  return {
    id: `row-hydrated-${brigade.toLowerCase().replace(/[^a-zа-яіїєґ0-9]+/gi, '-') || 'default'}-1`,
    brigade,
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
    sector: coordinates,
    notes: '',
    sortieTime: formatDateTimeUa(new Date()),
  };
}

function sanitizeStableRowKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-zа-яіїєґ0-9_-]+/gi, '_')
    .slice(0, 60);
}

interface MissionAccumulator {
  idUpper: string;
  displayId: string;
  name: string;
  nameTs: string;
  coordinates: string;
  coordsTs: string;
  inSector: string;
  inSectorTs: string;
  targetStatus: TargetStatus;
  activatedAt?: string;
  completedAt?: string;
  hadPriorCompletion: boolean;
  lastActivityTs: string;
  sorties: SortieRecord[];
  events: EventLogEntry[];
}

export function buildReconstructedMissions(params: {
  sorties: SortieRecord[];
  events: EventLogEntry[];
  workspaceMission: MissionConfig;
  workspaceOperationalRows: CrewOperationRow[];
  brigades: string[];
}): ReconstructedMissionProfile[] {
  const { sorties, events, workspaceMission, workspaceOperationalRows, brigades } = params;

  const wsIdUpper = normalizeMissionId(workspaceMission.id);
  const accMap = new Map<string, MissionAccumulator>();

  const ensureAcc = (rawId: string): MissionAccumulator => {
    const idUpper = normalizeMissionId(rawId);
    let acc = accMap.get(idUpper);
    if (!acc) {
      acc = {
        idUpper,
        displayId: rawId.trim(),
        name: '',
        nameTs: '',
        coordinates: '',
        coordsTs: '',
        inSector: '',
        inSectorTs: '',
        targetStatus: 'Активна',
        hadPriorCompletion: false,
        lastActivityTs: '',
        sorties: [],
        events: [],
      };
      accMap.set(idUpper, acc);
    } else if (rawId.trim()) {
      acc.displayId = rawId.trim();
    }
    return acc;
  };

  // Sort ascending chronologically so state transitions replay accurately
  const sortiesAsc = [...sorties].sort((a, b) =>
    (a.entryTimestamp || '').localeCompare(b.entryTimestamp || '')
  );
  const eventsAsc = [...events].sort((a, b) =>
    (a.timestamp || '').localeCompare(b.timestamp || '')
  );

  for (const s of sortiesAsc) {
    const rawId = (s.missionId || '').trim();
    if (!rawId) continue;
    const acc = ensureAcc(rawId);
    const ts = s.entryTimestamp || '';
    acc.sorties.push(s);
    if (ts >= acc.lastActivityTs) acc.lastActivityTs = ts;

    if (s.missionName?.trim() && ts >= acc.nameTs) {
      acc.name = s.missionName.trim();
      acc.nameTs = ts;
    }
    if (s.sector?.trim() && ts >= acc.coordsTs) {
      acc.coordinates = s.sector.trim();
      acc.coordsTs = ts;
    }
    if (typeof s.inSector === 'string' && s.inSector.trim() && ts >= acc.inSectorTs) {
      acc.inSector = s.inSector.trim();
      acc.inSectorTs = ts;
    }
  }

  for (const ev of eventsAsc) {
    const rawId = (ev.missionId || '').trim();
    if (!rawId) continue;
    const acc = ensureAcc(rawId);
    const ts = ev.timestamp || '';
    acc.events.push(ev);
    if (ts >= acc.lastActivityTs) acc.lastActivityTs = ts;

    if (ev.missionName?.trim() && ts >= acc.nameTs) {
      acc.name = ev.missionName.trim();
      acc.nameTs = ts;
    }
    if (ev.coordinates?.trim() && ts >= acc.coordsTs) {
      acc.coordinates = ev.coordinates.trim();
      acc.coordsTs = ts;
    }

    const titleLower = (ev.title || '').toLowerCase();
    const details = ev.details || '';

    if (titleLower.startsWith('зафіксовано місію') || titleLower.includes('відновлено в роботу')) {
      if (acc.targetStatus !== 'Активна' || acc.hadPriorCompletion) {
        // Re-activated after a previous completion: isolate the new active run from old sorties
        acc.activatedAt = ts;
      }
      acc.targetStatus = 'Активна';
      acc.completedAt = undefined;

      const parsedSector = parseInSectorFromDetails(details);
      if (parsedSector !== null && ts >= acc.inSectorTs) {
        acc.inSector = parsedSector;
        acc.inSectorTs = ts;
      }
    } else if (titleLower.includes('завершено:')) {
      const parsedStatus = parseCompletionStatusFromTitle(ev.title || '');
      if (parsedStatus) {
        acc.targetStatus = parsedStatus;
        acc.hadPriorCompletion = true;
        acc.completedAt =
          ev.dateFormatted && ev.timeFormatted
            ? `${ev.dateFormatted}, ${ev.timeFormatted}`
            : formatDateTimeUa(new Date(ts || Date.now()));
      }
      const parsedSector = parseInSectorFromDetails(details);
      if (parsedSector !== null && ts >= acc.inSectorTs) {
        acc.inSector = parsedSector;
        acc.inSectorTs = ts;
      }
    }
  }

  // Ensure workspace primary mission is represented if it has an ID
  if (wsIdUpper) {
    ensureAcc(workspaceMission.id);
  }

  const defaultBrigade = brigades[0] || '161 ОМБр';
  const profiles: ReconstructedMissionProfile[] = [];

  for (const acc of accMap.values()) {
    const isWorkspacePrimary = Boolean(wsIdUpper && acc.idUpper === wsIdUpper);

    const displayId = isWorkspacePrimary
      ? workspaceMission.id.trim() || acc.displayId
      : acc.displayId;
    const name = isWorkspacePrimary
      ? workspaceMission.name.trim() || acc.name
      : acc.name;
    const coordinates = isWorkspacePrimary
      ? workspaceMission.coordinates.trim() || acc.coordinates
      : acc.coordinates;
    const inSector = isWorkspacePrimary
      ? typeof workspaceMission.inSector === 'string'
        ? workspaceMission.inSector.trim()
        : acc.inSector
      : acc.inSector;
    const targetStatus: TargetStatus = isWorkspacePrimary
      ? workspaceMission.targetStatus || 'Активна'
      : acc.targetStatus;
    const locked = isWorkspacePrimary
      ? workspaceMission.locked
      : Boolean(displayId && name && coordinates);
    const activatedAt = isWorkspacePrimary
      ? workspaceMission.activatedAt || acc.activatedAt
      : acc.activatedAt;
    const completedAt = isWorkspacePrimary
      ? workspaceMission.completedAt || acc.completedAt
      : acc.completedAt;

    const isCompleted = targetStatus !== 'Активна';
    const isActive = Boolean(
      locked && displayId && name && coordinates && !isCompleted
    );

    // Filter sorties & events belonging to this mission's current cycle (if restarted after completion)
    const relevantSorties = acc.sorties.filter(
      (s) => !activatedAt || (s.entryTimestamp || '') >= activatedAt
    );
    const relevantEvents = acc.events.filter(
      (ev) => !activatedAt || (ev.timestamp || '') >= activatedAt
    );

    let dispatchedTotal = 0;
    let completedHitsTotal = 0;
    let missedHitsTotal = 0;

    // Build reconstructed CrewOperationRow[] strictly from sorties & operational events
    type RowBucket = {
      brigade: string;
      munition: string;
      crew: string;
      notes: string;
      outcome: SortieOutcome;
      sortieTime: string;
      hasActivity: boolean;
    };

    const rowMap = new Map<string, RowBucket>();
    const brigadeFirstSeenOrder: string[] = [];

    const ensureBucket = (brigadeRaw: string, munitionRaw: string): RowBucket => {
      const brigade = brigadeRaw.trim() || defaultBrigade;
      const munition = munitionRaw.trim();
      const key = `${brigade}__${munition}`;
      let bucket = rowMap.get(key);
      if (!bucket) {
        if (!brigadeFirstSeenOrder.includes(brigade)) {
          brigadeFirstSeenOrder.push(brigade);
        }
        bucket = {
          brigade,
          munition,
          crew: '',
          notes: '',
          outcome: 'Ціль уражено',
          sortieTime: formatDateTimeUa(new Date()),
          hasActivity: false,
        };
        rowMap.set(key, bucket);
      }
      return bucket;
    };

    for (const s of relevantSorties) {
      dispatchedTotal += s.dispatchedSorties || 0;
      completedHitsTotal += s.completedHits ?? s.completedSorties ?? 0;
      missedHitsTotal += s.missedHits || 0;

      const brigade = (s.brigade || '').trim();
      if (!brigade) continue;
      const bucket = ensureBucket(brigade, s.munition || '');
      bucket.hasActivity = true;

      const crewVal = (s.crew || '').trim();
      if (crewVal && (!bucket.crew || crewVal !== 'Розрахунок')) {
        bucket.crew = crewVal;
      }
      if (s.notes?.trim()) {
        bucket.notes = s.notes.trim();
      }
      if (s.outcome) {
        bucket.outcome = s.outcome;
      }
      if (s.sortieTime || s.entryTimeFormatted) {
        bucket.sortieTime = s.sortieTime || s.entryTimeFormatted;
      }
    }

    for (const ev of relevantEvents) {
      if (!OPERATIONAL_EVENT_CATEGORIES.has(ev.category)) continue;
      const brigade = (ev.brigade || '').trim();
      if (!brigade) continue;
      const munition = (ev.munition || '').trim();
      // If this brigade already has rows with a chosen munition, don't add a spare empty-munition row
      if (!munition && brigadeFirstSeenOrder.includes(brigade)) {
        const existingCrew = (ev.crew || '').trim();
        if (existingCrew && existingCrew !== 'Розрахунок') {
          for (const bucket of rowMap.values()) {
            if (bucket.brigade === brigade && !bucket.crew) {
              bucket.crew = existingCrew;
            }
          }
        }
        continue;
      }
      const bucket = ensureBucket(brigade, munition);
      bucket.hasActivity = true;
      const crewVal = (ev.crew || '').trim();
      if (crewVal && (!bucket.crew || crewVal !== 'Розрахунок')) {
        bucket.crew = crewVal;
      }
      if (ev.timeFormatted && ev.dateFormatted) {
        bucket.sortieTime = `${ev.dateFormatted} ${ev.timeFormatted.slice(0, 5)}`;
      }
    }

    // Drop redundant empty-munition rows if the same brigade also has named munition rows
    const brigadesWithMunitions = new Set<string>();
    for (const b of rowMap.values()) {
      if (b.munition) brigadesWithMunitions.add(b.brigade);
    }

    const reconstructedBuckets = Array.from(rowMap.values())
      .filter((b) => b.munition || !brigadesWithMunitions.has(b.brigade))
      .sort(
        (a, b) =>
          brigadeFirstSeenOrder.indexOf(a.brigade) -
          brigadeFirstSeenOrder.indexOf(b.brigade)
      );

    let rows: CrewOperationRow[] = reconstructedBuckets.map((b, idx) => ({
      id: `row-rec-${sanitizeStableRowKey(acc.idUpper)}-${sanitizeStableRowKey(
        b.brigade
      )}-${sanitizeStableRowKey(b.munition || 'empty')}-${idx}`,
      brigade: b.brigade,
      crew: b.crew,
      declaredSorties: 0,
      declaredAmmo: 0,
      dispatchedSorties: 0,
      dispatchedAmmo: 0,
      completedSorties: 0,
      completedHits: 0,
      missedHits: 0,
      munition: b.munition,
      outcome: b.outcome,
      sector: coordinates,
      notes: b.notes,
      sortieTime: b.sortieTime,
    }));

    // Merge live workspace rows when viewing the workspace's active primary mission
    // (preserves unsent brigade selections, notes, and staging counters without losing DB rows)
    if (isWorkspacePrimary && workspaceOperationalRows.length > 0) {
      const mergedRows = workspaceOperationalRows.map((r) => ({
        ...r,
        sector: coordinates || r.sector,
      }));
      const seenKeys = new Set(
        mergedRows.map((r) => `${r.brigade.trim()}__${r.munition.trim()}`)
      );
      for (const recRow of rows) {
        const key = `${recRow.brigade.trim()}__${recRow.munition.trim()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          mergedRows.push(recRow);
        }
      }
      // Group same brigade rows adjacently so OperationalPanels renders L-connectors cleanly
      const order: string[] = [];
      for (const r of mergedRows) {
        if (!order.includes(r.brigade)) order.push(r.brigade);
      }
      mergedRows.sort(
        (a, b) => order.indexOf(a.brigade) - order.indexOf(b.brigade)
      );
      rows = mergedRows;
    }

    if (rows.length === 0) {
      rows = [makeFallbackBlankRow(inSector || defaultBrigade, coordinates)];
    }

    const brigadesSet = new Set<string>();
    for (const r of rows) {
      if (r.brigade && (r.munition || rows.length > 1 || relevantSorties.length > 0)) {
        brigadesSet.add(r.brigade);
      }
    }
    if (brigadesSet.size === 0 && rows[0]?.brigade && relevantEvents.length > 0) {
      brigadesSet.add(rows[0].brigade);
    }

    profiles.push({
      id: displayId,
      name,
      coordinates,
      inSector,
      targetStatus,
      locked,
      activatedAt,
      completedAt,
      isActive,
      isCompleted,
      isWorkspacePrimary,
      lastActivityTs:
        acc.lastActivityTs ||
        activatedAt ||
        (isWorkspacePrimary ? new Date().toISOString() : ''),
      sortiesCount: relevantSorties.length,
      dispatchedTotal,
      completedHitsTotal,
      missedHitsTotal,
      brigadesList: Array.from(brigadesSet),
      rows,
    });
  }

  // Order: active missions first (latest activity first), then completed/archived (latest first)
  profiles.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.isWorkspacePrimary !== b.isWorkspacePrimary && a.isActive && b.isActive) {
      return a.isWorkspacePrimary ? -1 : 1;
    }
    return (b.lastActivityTs || '').localeCompare(a.lastActivityTs || '');
  });

  return profiles;
}

export function hasPendingOperationalInputs(rows: CrewOperationRow[]): boolean {
  return rows.some(
    (r) =>
      (r.declaredSorties || 0) > 0 ||
      (r.dispatchedSorties || 0) > 0 ||
      (r.completedSorties || 0) > 0 ||
      (r.missedHits || 0) > 0
  );
}
