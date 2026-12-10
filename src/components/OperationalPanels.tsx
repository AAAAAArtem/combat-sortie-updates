import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Crosshair,
  Globe,
  Lock,
  LockOpen,
  Minus,
  MinusCircle,
  Plus,
  Search,
  Target,
  X,
} from 'lucide-react';
import {
  CrewOperationRow,
  EventLogEntry,
  MissionConfig,
  SortieOutcome,
  SortieRecord,
} from '../types';
import { isMissionConfigActive } from './MissionContextBar';
import { formatDateTimeUa } from '../utils/time';
import { useBackdropClose } from '../utils/modalBackdrop';

export type { CrewOperationRow };

export function parseCrewEventDelta(ev: EventLogEntry): number {
  if (ev.category !== 'екіпажі') return 0;
  const src = `${ev.title || ''} ${ev.details || ''}`;
  const addMatch = src.match(/\(\+(\d+)\)/);
  if (addMatch) return Number(addMatch[1]) || 0;
  const subMatch = src.match(/\([−-](\d+)\)/);
  if (subMatch) return -(Number(subMatch[1]) || 0);
  return 0;
}

export function computeCrewEngagementTotal(
  events: EventLogEntry[],
  brigade: string,
  munition: string,
  missionId?: string,
  activatedAt?: string
): number {
  const targetIdUpper = (missionId || '').trim().toUpperCase();
  let total = 0;
  for (const ev of events) {
    if (ev.category !== 'екіпажі') continue;
    if (targetIdUpper && (ev.missionId || '').trim().toUpperCase() !== targetIdUpper) continue;
    if (activatedAt && (ev.timestamp || '') < activatedAt) continue;
    if (ev.brigade === brigade && ev.munition === munition) {
      total += parseCrewEventDelta(ev);
    }
  }
  return Math.max(0, total);
}

export interface SortieDraft {
  rows: CrewOperationRow[];
  activeRowId: string;
}

interface OperationalPanelsProps {
  mission: MissionConfig;
  draft: SortieDraft;
  sorties: SortieRecord[];
  events: EventLogEntry[];
  brigades: string[];
  munitions: string[];
  onChangeDraft: (patch: Partial<SortieDraft>) => void;
  onAddBrigade: (name: string) => void;
  onQuickStepLog: (
    actionLabel: string,
    category: 'екіпажі' | 'засіб' | 'відправлено' | 'влучання' | 'не влучання',
    brigade?: string,
    crew?: string,
    munition?: string
  ) => void;
  onRecordStage: (
    row: CrewOperationRow,
    stage: 'declared' | 'dispatched' | 'completed' | 'missed',
    amount: number
  ) => boolean;
  onAdjustStage: (
    row: CrewOperationRow,
    stage: 'declared' | 'dispatched' | 'completed' | 'missed',
    amount: number,
    reason: string
  ) => boolean;
  columnLocksResetVersion?: number;
  inactiveWarnPulseKey?: number;
  onInactiveMissionInteract?: () => void;
  readOnly?: boolean;
  readOnlyReason?: string;
}

type ColumnLockKey = 'brigade' | 'declared' | 'munition' | 'dispatched' | 'completed' | 'missed';

const DEFAULT_COLUMN_LOCKS: Record<ColumnLockKey, boolean> = {
  brigade: false,
  declared: false,
  munition: false,
  dispatched: false,
  completed: false,
  missed: false,
};

const STAGE_LABELS: Record<'declared' | 'dispatched' | 'completed' | 'missed', string> = {
  declared: 'Залучено екіпажів',
  dispatched: 'Відправлено',
  completed: 'Влучання в ціль',
  missed: 'НЕ влучання в ціль',
};

const CORRECTION_REASON_PRESETS = [
  'Помилковий ввід',
  'Дублювання запису',
  'Уточнення результату',
  'Скасування вильоту',
];

interface LinkedCounterCellProps {
  dbLabel: string;
  inputLabel: string;
  dbTotalValue: number;
  pendingValue: number;
  onChangePending: (val: number) => void;
  onTransfer: () => void;
  onRequestDecrement: () => void;
  transferTitle: string;
  onRowFocus: () => void;
  locked?: boolean;
}

const LinkedCounterCell: React.FC<LinkedCounterCellProps> = ({
  dbLabel,
  inputLabel,
  dbTotalValue,
  pendingValue,
  onChangePending,
  onTransfer,
  onRequestDecrement,
  transferTitle,
  onRowFocus,
  locked = false,
}) => {
  const adjustPending = (delta: number) => {
    if (locked) return;
    onRowFocus();
    onChangePending(Math.max(0, pendingValue + delta));
  };

  return (
    <div
      className={`flex items-center justify-start gap-0.5 min-w-0 transition-opacity ${
        locked ? 'opacity-60' : ''
      }`}
    >
      <button
        type="button"
        disabled={locked || dbTotalValue <= 0}
        onClick={(e) => {
          e.stopPropagation();
          if (locked) return;
          onRowFocus();
          onRequestDecrement();
        }}
        title={
          locked
            ? 'Стовпець заблоковано замком'
            : dbTotalValue > 0
            ? 'Відмінусувати вже занесене значення з бази (з поміткою коригування)'
            : 'У базі немає значень для відмінусування'
        }
        aria-label={`Відмінусувати з бази (${dbLabel})`}
        className="w-6 h-8 shrink-0 rounded bg-[#2B1F20] hover:bg-[#42292B] border border-[#613B3E] flex items-center justify-center text-[#F0A4A4] transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-[#2B1F20]"
      >
        <MinusCircle className="w-3.5 h-3.5" />
      </button>

      <div className="flex items-center gap-0.5 min-w-0">
        <input
          type="number"
          readOnly
          tabIndex={-1}
          aria-label={dbLabel}
          title={`${dbLabel}: ${dbTotalValue} (зафіксовано в базі)`}
          value={dbTotalValue}
          onClick={(e) => {
            e.stopPropagation();
            onRowFocus();
          }}
          className="w-9 h-8 rounded bg-[#14191D] border border-[#323C34] text-center font-mono-tabular text-sm font-semibold text-[#97AA92] focus:outline-none cursor-default select-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        <input
          type="number"
          min={0}
          disabled={locked}
          aria-label={inputLabel}
          title={locked ? 'Стовпець заблоковано замком' : inputLabel}
          value={pendingValue}
          onFocus={(e) => {
            if (locked) return;
            onRowFocus();
            e.target.select();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onRowFocus();
          }}
          onChange={(e) => {
            if (locked) return;
            const parsed = Math.max(0, parseInt(e.target.value || '0', 10) || 0);
            onChangePending(parsed);
          }}
          className={`w-9 h-8 rounded bg-[#1A2024] border text-center font-mono-tabular text-sm font-semibold text-[#E8EFE2] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            locked
              ? 'border-[#3A433D] cursor-not-allowed text-[#8B988D]'
              : 'border-[#5D6E52] focus:border-[#8BA866]'
          }`}
        />
      </div>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          disabled={locked}
          onClick={(e) => {
            e.stopPropagation();
            adjustPending(-1);
          }}
          title={locked ? 'Стовпець заблоковано замком' : `Зменшити (${inputLabel})`}
          aria-label={`Зменшити (${inputLabel})`}
          className="w-7 h-8 rounded bg-[#273127] hover:bg-[#344134] border border-[#4F5D4B] flex items-center justify-center text-[#DCE5D4] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-[#273127]"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={locked}
          onClick={(e) => {
            e.stopPropagation();
            adjustPending(1);
          }}
          title={locked ? 'Стовпець заблоковано замком' : `Збільшити (${inputLabel})`}
          aria-label={`Збільшити (${inputLabel})`}
          className="w-7 h-8 rounded bg-[#324030] hover:bg-[#41533E] border border-[#5D6D58] flex items-center justify-center text-[#EDF4E7] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-[#324030]"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={locked}
          onClick={(e) => {
            e.stopPropagation();
            if (locked) return;
            onRowFocus();
            onTransfer();
          }}
          title={locked ? 'Стовпець заблоковано замком' : transferTitle}
          className="w-7 h-8 rounded bg-[#232B24] hover:bg-[#3A4738] border border-[#4D5B49] flex items-center justify-center text-[#B5C69A] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-[#232B24]"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const OperationalPanels: React.FC<OperationalPanelsProps> = ({
  mission,
  draft,
  sorties,
  events,
  brigades,
  munitions,
  onChangeDraft,
  onAddBrigade,
  onQuickStepLog,
  onRecordStage,
  onAdjustStage,
  columnLocksResetVersion = 0,
  inactiveWarnPulseKey = 0,
  onInactiveMissionInteract,
  readOnly = false,
  readOnlyReason,
}) => {
  const [newBrigade, setNewBrigade] = useState('');
  const [showBrigadeInput, setShowBrigadeInput] = useState(false);
  const [showBrigadeMenu, setShowBrigadeMenu] = useState(false);
  const [unlockedBrigadeRows, setUnlockedBrigadeRows] = useState<Record<string, boolean>>({});
  const [lockedColumns, setLockedColumns] = useState<Record<ColumnLockKey, boolean>>(
    () => ({ ...DEFAULT_COLUMN_LOCKS })
  );
  const [showInactiveWarn, setShowInactiveWarn] = useState(false);
  const brigadeMenuRef = useRef<HTMLDivElement | null>(null);
  const brigadeSelectRefs = useRef<Record<string, HTMLSelectElement | null>>({});

  const isMissionActive = isMissionConfigActive(mission);
  const isMissionCompleted = (mission.targetStatus || 'Активна') !== 'Активна';
  const isUnactivatedDraft = !isMissionActive && !isMissionCompleted;

  useEffect(() => {
    if (readOnly) {
      setShowBrigadeMenu(false);
      setShowBrigadeInput(false);
      setUnlockedBrigadeRows({});
    }
  }, [readOnly]);

  useEffect(() => {
    if (!isUnactivatedDraft) {
      setShowInactiveWarn(false);
      return;
    }
    if (inactiveWarnPulseKey <= 0) return;
    setShowInactiveWarn(true);
    const timer = window.setTimeout(() => setShowInactiveWarn(false), 4500);
    return () => window.clearTimeout(timer);
  }, [inactiveWarnPulseKey, isUnactivatedDraft]);

  const notifyIfInactiveMission = () => {
    if (readOnly) return;
    if (isUnactivatedDraft) {
      setShowInactiveWarn(true);
      onInactiveMissionInteract?.();
    }
  };

  useEffect(() => {
    if (columnLocksResetVersion > 0) {
      setLockedColumns({ ...DEFAULT_COLUMN_LOCKS });
    }
  }, [columnLocksResetVersion]);

  const toggleColumnLock = (col: ColumnLockKey) => {
    if (readOnly) return;
    setLockedColumns((prev) => {
      const nextLocked = !prev[col];
      if (col === 'brigade' && nextLocked) {
        setShowBrigadeMenu(false);
        setShowBrigadeInput(false);
      }
      return { ...prev, [col]: nextLocked };
    });
  };

  const renderColumnLockBtn = (col: ColumnLockKey, colTitle: string) => {
    const isLocked = readOnly || lockedColumns[col];
    return (
      <button
        type="button"
        disabled={readOnly}
        aria-pressed={isLocked}
        aria-label={
          isLocked
            ? `Розблокувати стовпець «${colTitle}»`
            : `Заблокувати стовпець «${colTitle}»`
        }
        title={
          readOnly
            ? readOnlyReason || 'Редагування вимкнено'
            : isLocked
            ? `Стовпець «${colTitle}» заблоковано — натисніть, щоб відкрити`
            : `Стовпець «${colTitle}» відкритий — натисніть, щоб заблокувати редагування`
        }
        onClick={(e) => {
          e.stopPropagation();
          if (readOnly) return;
          toggleColumnLock(col);
        }}
        className={`w-6 h-6 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          isLocked
            ? 'bg-[#2E2718] border-[#9C823D] text-[#E6C86E] hover:bg-[#3A311E]'
            : 'bg-[#222B24] border-[#465341] text-[#9EB297] hover:text-[#E2ECE0] hover:border-[#6A835F]'
        }`}
      >
        {isLocked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
      </button>
    );
  };

  const [pendingDecrement, setPendingDecrement] = useState<{
    row: CrewOperationRow;
    stage: 'declared' | 'dispatched' | 'completed' | 'missed';
    dbTotal: number;
    amount: number;
    reason: string;
  } | null>(null);

  const closeDecrementModal = () => setPendingDecrement(null);
  const { dialogRef: decDialogRef, backdropProps: decBackdropProps } = useBackdropClose(
    Boolean(pendingDecrement),
    closeDecrementModal
  );

  const activeMissionIdUpper = mission.id.trim().toUpperCase();
  const activeMissionStart = mission.activatedAt || '';

  const recordedMunitionKeys = React.useMemo(() => {
    const keys = new Set<string>();
    if (!activeMissionIdUpper) return keys;
    sorties.forEach((s) => {
      if ((s.missionId || '').trim().toUpperCase() !== activeMissionIdUpper) return;
      if (activeMissionStart && (s.entryTimestamp || '') < activeMissionStart) return;
      if (s.brigade && s.munition) {
        keys.add(`${s.brigade}__${s.munition}`);
      }
    });
    events.forEach((ev) => {
      if ((ev.missionId || '').trim().toUpperCase() !== activeMissionIdUpper) return;
      if (activeMissionStart && (ev.timestamp || '') < activeMissionStart) return;
      if (ev.brigade && ev.munition) {
        keys.add(`${ev.brigade}__${ev.munition}`);
      }
    });
    return keys;
  }, [sorties, events, activeMissionIdUpper, activeMissionStart]);

  const dbTotalsByRowKey = React.useMemo(() => {
    const map = new Map<
      string,
      { declared: number; dispatched: number; completed: number; missed: number }
    >();
    if (!activeMissionIdUpper) return map;
    sorties.forEach((s) => {
      if ((s.missionId || '').trim().toUpperCase() !== activeMissionIdUpper) return;
      if (activeMissionStart && (s.entryTimestamp || '') < activeMissionStart) return;
      if (!s.brigade || !s.munition) return;
      const key = `${s.brigade}__${s.munition}`;
      const cur = map.get(key) || {
        declared: 0,
        dispatched: 0,
        completed: 0,
        missed: 0,
      };
      cur.dispatched += s.dispatchedSorties || 0;
      cur.completed += s.completedHits ?? s.completedSorties ?? 0;
      cur.missed += s.missedHits || 0;
      map.set(key, cur);
    });
    events.forEach((ev) => {
      if (ev.category !== 'екіпажі' || !ev.brigade || !ev.munition) return;
      if ((ev.missionId || '').trim().toUpperCase() !== activeMissionIdUpper) return;
      if (activeMissionStart && (ev.timestamp || '') < activeMissionStart) return;
      const delta = parseCrewEventDelta(ev);
      if (delta === 0) return;
      const key = `${ev.brigade}__${ev.munition}`;
      const cur = map.get(key) || {
        declared: 0,
        dispatched: 0,
        completed: 0,
        missed: 0,
      };
      cur.declared += delta;
      map.set(key, cur);
    });
    map.forEach((val) => {
      if (val.declared < 0) val.declared = 0;
    });
    return map;
  }, [sorties, events, activeMissionIdUpper, activeMissionStart]);

  useEffect(() => {
    if (!showBrigadeMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (brigadeMenuRef.current && !brigadeMenuRef.current.contains(e.target as Node)) {
        setShowBrigadeMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowBrigadeMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showBrigadeMenu]);

  const activeRow =
    draft.rows.find((r) => r.id === draft.activeRowId) || draft.rows[0];

  const updateRow = (rowId: string, patch: Partial<CrewOperationRow>) => {
    if (readOnly) return;
    notifyIfInactiveMission();
    onChangeDraft({
      activeRowId: rowId,
      rows: draft.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });
  };

  const makeBlankRow = (brigadeName: string): CrewOperationRow => ({
    id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    brigade: brigadeName,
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
    sector: mission.coordinates,
    notes: '',
    sortieTime: formatDateTimeUa(new Date()),
  });

  const addBrigadeRow = (brigadeName: string) => {
    if (readOnly) return;
    notifyIfInactiveMission();
    const newRow = makeBlankRow(brigadeName);
    setUnlockedBrigadeRows((prev) => ({ ...prev, [newRow.id]: false }));
    let lastMatchIdx = -1;
    for (let i = draft.rows.length - 1; i >= 0; i--) {
      if (draft.rows[i].brigade === brigadeName) {
        lastMatchIdx = i;
        break;
      }
    }
    if (lastMatchIdx !== -1) {
      const nextRows = [...draft.rows];
      nextRows.splice(lastMatchIdx + 1, 0, newRow);
      onChangeDraft({
        rows: nextRows,
        activeRowId: newRow.id,
      });
      return;
    }
    onChangeDraft({
      rows: [...draft.rows, newRow],
      activeRowId: newRow.id,
    });
  };

  const addCrewForBrigadeAfterRow = (rowId: string) => {
    if (readOnly) return;
    notifyIfInactiveMission();
    const idx = draft.rows.findIndex((r) => r.id === rowId);
    if (idx === -1) return;
    const targetBrigade = draft.rows[idx].brigade;
    let insertAt = idx;
    while (
      insertAt + 1 < draft.rows.length &&
      draft.rows[insertAt + 1].brigade === targetBrigade
    ) {
      insertAt++;
    }
    const newRow = makeBlankRow(targetBrigade);
    setUnlockedBrigadeRows((prev) => ({ ...prev, [newRow.id]: false }));
    const nextRows = [...draft.rows];
    nextRows.splice(insertAt + 1, 0, newRow);
    onChangeDraft({
      rows: nextRows,
      activeRowId: newRow.id,
    });
  };

  const updateBrigadeGroup = (startIdx: number, nextBrigade: string) => {
    if (readOnly) return;
    notifyIfInactiveMission();
    const prevBrigade = draft.rows[startIdx]?.brigade;
    const rowId = draft.rows[startIdx]?.id;
    if (!prevBrigade || !rowId) return;
    let endIdx = startIdx;
    while (
      endIdx + 1 < draft.rows.length &&
      draft.rows[endIdx + 1].brigade === prevBrigade
    ) {
      endIdx++;
    }
    setUnlockedBrigadeRows((prev) => ({ ...prev, [rowId]: false }));
    onChangeDraft({
      activeRowId: rowId,
      rows: draft.rows.map((r, i) =>
        i >= startIdx && i <= endIdx ? { ...r, brigade: nextBrigade } : r
      ),
    });
  };

  const removeRow = (rowId: string) => {
    if (readOnly) return;
    if (draft.rows.length <= 1) return;
    const nextRows = draft.rows.filter((r) => r.id !== rowId);
    const nextActiveId =
      draft.activeRowId === rowId ? nextRows[0].id : draft.activeRowId;
    onChangeDraft({
      rows: nextRows,
      activeRowId: nextActiveId,
    });
  };

  const brigadeQuery = newBrigade.trim().toLowerCase();
  const matchingBrigades = React.useMemo(() => {
    if (!brigadeQuery) return [];
    return brigades.filter((b) => b.toLowerCase().includes(brigadeQuery));
  }, [brigades, brigadeQuery]);

  const exactBrigadeMatch = React.useMemo(() => {
    if (!brigadeQuery) return undefined;
    return brigades.find((b) => b.toLowerCase() === brigadeQuery);
  }, [brigades, brigadeQuery]);

  const handleSaveNewBrigade = () => {
    if (readOnly) return;
    const trimmed = newBrigade.trim();
    if (!trimmed) return;
    if (exactBrigadeMatch) {
      addBrigadeRow(exactBrigadeMatch);
    } else {
      onAddBrigade(trimmed);
      addBrigadeRow(trimmed);
    }
    setNewBrigade('');
    setShowBrigadeInput(false);
  };

  return (
    <section
      aria-label="Панель оперативного обліку вильотів"
      className="tactical-panel rounded p-3 space-y-2.5 overflow-x-auto"
    >
      {readOnly && readOnlyReason && (
        <div
          role="status"
          className="flex items-center gap-2 px-3 py-1.5 rounded bg-[#1E2730] border border-[#3B4D5E] text-xs text-[#C2D4E4]"
        >
          <Lock className="w-3.5 h-3.5 text-[#8DB4D8] shrink-0" />
          <span className="font-medium">{readOnlyReason}</span>
        </div>
      )}
      {!readOnly && isUnactivatedDraft && showInactiveWarn && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded bg-[#342914] border border-[#C99B3B] text-xs text-[#F7DA88]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#F2BD4E] shrink-0" />
            <span className="truncate font-medium">
              Місія не активована — заповніть параметри місії вище та натисніть «Зафіксувати».
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowInactiveWarn(false)}
            aria-label="Приховати попередження"
            className="text-[#E5C97B] hover:text-white p-0.5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="min-w-[1260px] space-y-2">
        {/* Unified 6-Column Header Row */}
        <div className="grid grid-cols-[minmax(175px,1.05fr)_minmax(198px,1fr)_minmax(230px,1.35fr)_minmax(198px,1fr)_minmax(198px,1fr)_minmax(198px,1fr)] gap-2 pb-2 border-b border-[#465341] items-center">
          {/* Col 1: БРИГАДА */}
          <div
            ref={brigadeMenuRef}
            className="relative flex items-center justify-between gap-1.5"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {renderColumnLockBtn('brigade', 'Бригада')}
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase truncate">
                Бригада
              </h2>
            </div>
            <button
              type="button"
              disabled={readOnly || lockedColumns.brigade}
              aria-haspopup="listbox"
              aria-expanded={showBrigadeMenu}
              onClick={() => {
                if (readOnly || lockedColumns.brigade) return;
                notifyIfInactiveMission();
                setShowBrigadeMenu((v) => !v);
              }}
              title={
                readOnly
                  ? readOnlyReason || 'Тільки перегляд'
                  : lockedColumns.brigade
                  ? 'Стовпець заблоковано замком'
                  : 'Обрати бригаду'
              }
              className="px-2 py-1 text-xs rounded bg-[#2B3529] hover:bg-[#384535] border border-[#54634E] text-[#DCE6D3] whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#2B3529]"
            >
              <span>Обрати</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showBrigadeMenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showBrigadeMenu && (
              <div
                role="listbox"
                aria-label="Список бригад"
                className="absolute left-0 top-full mt-1.5 z-30 w-52 rounded bg-[#1B2227] border border-[#4D5D49] shadow-lg py-1"
              >
                <div className="max-h-48 overflow-y-auto divide-y divide-[#252E28]">
                  {brigades.map((b) => {
                    const isAlreadyAdded = draft.rows.some((r) => r.brigade === b);
                    return (
                      <button
                        key={b}
                        type="button"
                        role="option"
                        aria-selected={isAlreadyAdded}
                        onClick={() => {
                          addBrigadeRow(b);
                          setShowBrigadeMenu(false);
                        }}
                        className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isAlreadyAdded
                            ? 'bg-[#2C3728] text-[#EFF5EA] font-semibold'
                            : 'text-[#CFD9CE] hover:bg-[#26302A]'
                        }`}
                      >
                        <span className="truncate">{b}</span>
                        {isAlreadyAdded && (
                          <Check className="w-3.5 h-3.5 text-[#9FD68C] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="border-t border-[#344036] mt-1 pt-1 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowBrigadeMenu(false);
                      setShowBrigadeInput(true);
                    }}
                    className="w-full px-2 py-1.5 rounded text-left text-xs text-[#B7C9A5] hover:bg-[#283329] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Додати нову бригаду</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Col 2: ЗАЛУЧЕНО ЕКІПАЖІВ */}
          <div className="flex items-center justify-between gap-1.5 border-l border-[#465341] pl-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderColumnLockBtn('declared', 'Залучено екіпажів')}
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase leading-tight">
                Залучено екіпажів
              </h2>
            </div>
            <span className="text-[11px] text-[#A8B69F] shrink-0">Екіп.</span>
          </div>

          {/* Col 3: ЗАСІБ УРАЖЕННЯ */}
          <div className="flex items-center justify-between gap-1.5 border-l border-[#465341] pl-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderColumnLockBtn('munition', 'Засіб ураження')}
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase truncate">
                Засіб ураження
              </h2>
            </div>
            <span className="text-[11px] text-[#A8B69F] shrink-0">+ додати засіб</span>
          </div>

          {/* Col 4: ВІДПРАВЛЕНО */}
          <div className="flex items-center justify-between gap-1.5 border-l border-[#465341] pl-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderColumnLockBtn('dispatched', 'Відправлено')}
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase truncate">
                Відправлено
              </h2>
            </div>
            <span className="text-[11px] text-[#A8B69F] shrink-0">Вил. / БК</span>
          </div>

          {/* Col 5: ВЛУЧАННЯ В ЦІЛЬ */}
          <div className="flex items-center justify-between gap-1.5 border-l border-[#465341] pl-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderColumnLockBtn('completed', 'Влучання в ціль')}
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase leading-tight">
                Влучання в ціль
              </h2>
            </div>
            <span className="text-[11px] text-[#A8B69F] shrink-0">Ураж.</span>
          </div>

          {/* Col 6: НЕ ВЛУЧАННЯ В ЦІЛЬ */}
          <div className="flex items-center justify-between gap-1.5 border-l border-[#465341] pl-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderColumnLockBtn('missed', 'НЕ влучання в ціль')}
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase leading-tight">
                НЕ влучання в ціль
              </h2>
            </div>
            <span className="text-[11px] text-[#A8B69F] shrink-0">Промах</span>
          </div>
        </div>

        {/* Inline New Brigade Input with parallel live search */}
        {showBrigadeInput && (
          <div className="max-w-sm pb-1 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#879B82] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={newBrigade}
                  onChange={(e) => setNewBrigade(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveNewBrigade();
                    if (e.key === 'Escape') {
                      setShowBrigadeInput(false);
                      setNewBrigade('');
                    }
                  }}
                  placeholder="Введіть назву нової бригади (пошук у списку)..."
                  className="tactical-input rounded pl-7 pr-2 py-1 text-xs w-full"
                />
              </div>
              <button
                type="button"
                disabled={!newBrigade.trim()}
                onClick={handleSaveNewBrigade}
                className="tactical-btn-olive rounded px-2.5 py-1 text-xs font-medium shrink-0 cursor-pointer disabled:opacity-45"
              >
                {exactBrigadeMatch ? 'Обрати' : 'Створити'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowBrigadeInput(false);
                  setNewBrigade('');
                }}
                aria-label="Закрити поле нової бригади"
                className="p-1 rounded bg-[#232A27] text-[#9BA999] hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {brigadeQuery.length > 0 && (
              <div className="rounded bg-[#182024] border border-[#42523F] overflow-hidden shadow-md">
                {matchingBrigades.length > 0 ? (
                  <>
                    <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-[#9BB094] bg-[#1E2723] border-b border-[#2E3A30] flex items-center justify-between gap-2">
                      <span>Збіги у списку бригад ({matchingBrigades.length})</span>
                      {exactBrigadeMatch && (
                        <span className="text-[#E5C168] normal-case font-semibold">
                          Вже існує
                        </span>
                      )}
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-[#253028]">
                      {matchingBrigades.map((b) => {
                        const isAdded = draft.rows.some((r) => r.brigade === b);
                        const isExact = b.toLowerCase() === brigadeQuery;
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => {
                              addBrigadeRow(b);
                              setNewBrigade('');
                              setShowBrigadeInput(false);
                            }}
                            className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              isExact
                                ? 'bg-[#2B3726] text-[#F1F7EC] font-semibold'
                                : 'text-[#D2DDD0] hover:bg-[#242F27]'
                            }`}
                          >
                            <span className="truncate">{b}</span>
                            <span className="text-[10px] text-[#96C785] shrink-0 flex items-center gap-1">
                              {isAdded ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  У панелі
                                </>
                              ) : (
                                'Обрати'
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="px-2.5 py-1.5 text-[11px] text-[#97AA92]">
                    Збігів не знайдено — буде створено нову бригаду{' '}
                    <strong className="text-[#E6EFE2]">«{newBrigade.trim()}»</strong>.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Linked 6-Column Crew Rows */}
        <div className="space-y-1.5">
          {draft.rows.map((row, idx) => {
            const isActive = row.id === activeRow?.id;
            const isEmptyMunition = row.munition === '';
            const isSameBrigadeAsPrev =
              idx > 0 && draft.rows[idx - 1].brigade === row.brigade;
            const rowKey = row.munition ? `${row.brigade}__${row.munition}` : '';
            const isMunitionRecorded = Boolean(rowKey && recordedMunitionKeys.has(rowKey));
            const dbTotals = (rowKey && dbTotalsByRowKey.get(rowKey)) || {
              declared: 0,
              dispatched: 0,
              completed: 0,
              missed: 0,
            };
            return (
              <div
                key={row.id}
                onClick={() => {
                  if (!readOnly) onChangeDraft({ activeRowId: row.id });
                }}
                className={`grid grid-cols-[minmax(175px,1.05fr)_minmax(198px,1fr)_minmax(230px,1.35fr)_minmax(198px,1fr)_minmax(198px,1fr)_minmax(198px,1fr)] gap-2 items-center rounded p-1 transition-colors ${
                  readOnly ? 'cursor-default' : 'cursor-pointer'
                } ${
                  isActive
                    ? 'bg-[#394835]/65 ring-1 ring-[#667D50]'
                    : 'hover:bg-[#2D382B]/40'
                }`}
              >
                {/* Col 1: Brigade (shown once per brigade group) */}
                <div className="flex items-center gap-1.5 min-w-0">
                  {isSameBrigadeAsPrev ? (
                    <>
                      <div
                        aria-hidden="true"
                        className="w-8 h-8 flex items-center justify-center shrink-0"
                      >
                        <span className="w-3 h-4 border-l border-b border-[#52624C] rounded-bl -mt-2" />
                      </div>
                      <div className="flex-1 min-w-0" />
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={readOnly || lockedColumns.brigade}
                        aria-pressed={
                          !readOnly && Boolean(unlockedBrigadeRows[row.id]) && !lockedColumns.brigade
                        }
                        aria-label={
                          readOnly || lockedColumns.brigade
                            ? 'Стовпець «Бригада» заблоковано'
                            : unlockedBrigadeRows[row.id]
                            ? `Заблокувати зміну бригади (${row.brigade})`
                            : `Розблокувати зміну бригади (${row.brigade})`
                        }
                        title={
                          readOnly
                            ? readOnlyReason || 'Тільки перегляд'
                            : lockedColumns.brigade
                            ? 'Стовпець «Бригада» заблоковано замком'
                            : unlockedBrigadeRows[row.id]
                            ? 'Запобіжник відкрито — можна змінити бригаду (натисніть, щоб заблокувати)'
                            : 'Запобіжник закрито — натисніть, щоб відкрити меню зміни бригади'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (readOnly || lockedColumns.brigade) return;
                          const willUnlock = !unlockedBrigadeRows[row.id];
                          setUnlockedBrigadeRows((prev) => ({
                            ...prev,
                            [row.id]: willUnlock,
                          }));
                          onChangeDraft({ activeRowId: row.id });
                          if (willUnlock) {
                            window.requestAnimationFrame(() => {
                              const sel = brigadeSelectRefs.current[row.id];
                              if (sel) {
                                sel.focus();
                                try {
                                  (sel as HTMLSelectElement & { showPicker?: () => void }).showPicker?.();
                                } catch {
                                  // ignore browsers that require direct user gesture on select
                                }
                              }
                            });
                          }
                        }}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          !readOnly && unlockedBrigadeRows[row.id] && !lockedColumns.brigade
                            ? 'bg-[#283625] border-[#7AA65B] text-[#A9DF8A] hover:bg-[#32442E]'
                            : 'bg-[#1C2327] border-[#6A5E36] text-[#CBB56D] hover:bg-[#272D2B]'
                        }`}
                      >
                        {!readOnly && unlockedBrigadeRows[row.id] && !lockedColumns.brigade ? (
                          <LockOpen className="w-3.5 h-3.5" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <select
                        ref={(el) => {
                          brigadeSelectRefs.current[row.id] = el;
                        }}
                        aria-label={`Бригада рядка ${idx + 1}`}
                        value={row.brigade}
                        disabled={readOnly || lockedColumns.brigade || !unlockedBrigadeRows[row.id]}
                        onChange={(e) => updateBrigadeGroup(idx, e.target.value)}
                        title={
                          readOnly
                            ? readOnlyReason || 'Тільки перегляд'
                            : lockedColumns.brigade
                            ? 'Стовпець «Бригада» заблоковано замком'
                            : unlockedBrigadeRows[row.id]
                            ? 'Оберіть бригаду'
                            : 'Вибір бригади заблоковано запобіжником'
                        }
                        className={`tactical-input rounded px-2 py-1.5 text-xs font-semibold w-full min-w-0 ${
                          !readOnly && unlockedBrigadeRows[row.id] && !lockedColumns.brigade
                            ? 'cursor-pointer border-[#7AA65B]'
                            : 'cursor-not-allowed opacity-75'
                        }`}
                      >
                        {row.brigade && !brigades.includes(row.brigade) && (
                          <option value={row.brigade}>{row.brigade}</option>
                        )}
                        {brigades.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                  {draft.rows.length > 1 && !readOnly && (
                    <button
                      type="button"
                      disabled={lockedColumns.brigade}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (lockedColumns.brigade) return;
                        removeRow(row.id);
                      }}
                      title={
                        lockedColumns.brigade
                          ? 'Стовпець «Бригада» заблоковано замком'
                          : isSameBrigadeAsPrev
                          ? 'Прибрати засіб ураження'
                          : 'Прибрати рядок'
                      }
                      className="w-6 h-8 rounded bg-[#232A27] hover:bg-[#3B2628] border border-[#445147] hover:border-[#784346] flex items-center justify-center text-[#9BA999] hover:text-[#F0A0A0] shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Col 2: ЗАЛУЧЕНО ЕКІПАЖІВ (Linked to Row & DB) */}
                <div className="border-l border-[#3D493A] pl-2.5">
                  <LinkedCounterCell
                    dbLabel={`В базі Залучено екіпажів (${row.brigade} · ${row.munition || 'засіб не обрано'})`}
                    inputLabel={`Додати до Залучено екіпажів (${row.brigade})`}
                    dbTotalValue={dbTotals.declared}
                    pendingValue={row.declaredSorties}
                    onRowFocus={() => {
                      if (!readOnly) onChangeDraft({ activeRowId: row.id });
                    }}
                    onChangePending={(val) =>
                      updateRow(row.id, { declaredSorties: val, declaredAmmo: val })
                    }
                    onTransfer={() => {
                      const amount = row.declaredSorties > 0 ? row.declaredSorties : 1;
                      if (onRecordStage(row, 'declared', amount)) {
                        updateRow(row.id, {
                          declaredSorties: 0,
                          declaredAmmo: 0,
                          sortieTime: formatDateTimeUa(new Date()),
                        });
                      }
                    }}
                    onRequestDecrement={() => {
                      if (dbTotals.declared <= 0) return;
                      const initialAmt =
                        row.declaredSorties > 0
                          ? Math.min(row.declaredSorties, dbTotals.declared)
                          : 1;
                      setPendingDecrement({
                        row,
                        stage: 'declared',
                        dbTotal: dbTotals.declared,
                        amount: initialAmt,
                        reason: 'Помилковий ввід',
                      });
                    }}
                    transferTitle="Зафіксувати Залучено екіпажів в базу"
                    locked={readOnly || lockedColumns.declared}
                  />
                </div>

                {/* Col 3: Засіб ураження */}
                <div
                  className={`flex items-center gap-1.5 min-w-0 border-l border-[#3D493A] pl-2.5 transition-opacity ${
                    readOnly || lockedColumns.munition ? 'opacity-60' : ''
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full bg-[#1C2327] border flex items-center justify-center shrink-0 ${
                      isEmptyMunition
                        ? 'border-[#A2934C]'
                        : isActive
                        ? 'border-[#88A164]'
                        : 'border-[#455143]'
                    }`}
                  >
                    <Target
                      className={`w-4 h-4 ${
                        isEmptyMunition ? 'text-[#D4BC6A]' : 'text-[#A7B89B]'
                      }`}
                    />
                  </div>
                  <select
                    aria-label={`Засіб ураження для ${row.brigade} (${idx + 1})`}
                    value={row.munition}
                    disabled={readOnly || lockedColumns.munition}
                    onChange={(e) => updateRow(row.id, { munition: e.target.value })}
                    title={
                      readOnly
                        ? readOnlyReason || 'Тільки перегляд'
                        : lockedColumns.munition
                        ? 'Стовпець заблоковано замком'
                        : undefined
                    }
                    className={`tactical-input rounded px-2 py-1.5 text-xs w-full min-w-0 ${
                      readOnly || lockedColumns.munition
                        ? 'cursor-not-allowed opacity-75'
                        : 'cursor-pointer'
                    } ${isEmptyMunition ? 'border-[#968A4B] text-[#C8BE8C]' : ''}`}
                  >
                    <option value="">Оберіть засіб...</option>
                    {row.munition && !munitions.includes(row.munition) && (
                      <option value={row.munition}>{row.munition}</option>
                    )}
                    {munitions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={readOnly || lockedColumns.munition}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (readOnly || lockedColumns.munition) return;
                      onChangeDraft({ activeRowId: row.id });
                      onQuickStepLog(
                        `${row.brigade} · ${row.munition || 'Засіб ураження'}: засіб на позиції`,
                        'засіб',
                        row.brigade,
                        row.crew || undefined,
                        row.munition || undefined
                      );
                    }}
                    title={
                      readOnly
                        ? readOnlyReason || 'Тільки перегляд'
                        : lockedColumns.munition
                        ? 'Стовпець заблоковано замком'
                        : isMunitionRecorded
                        ? 'Засіб ураження занесено в базу / журнал'
                        : 'Засіб ураження не занесено в базу — натисніть, щоб занести в журнал'
                    }
                    className={`w-8 h-8 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isMunitionRecorded
                        ? 'bg-[#1F3A26] hover:bg-[#284B31] border-[#57C96B] text-[#7BE38E] shadow-[0_0_8px_rgba(87,201,107,0.3)]'
                        : 'bg-[#3E3317] hover:bg-[#4F411E] border-[#C7A13B] text-[#F5D36C] shadow-[0_0_8px_rgba(229,184,72,0.3)]'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      disabled={lockedColumns.munition}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (lockedColumns.munition) return;
                        addCrewForBrigadeAfterRow(row.id);
                      }}
                      title={
                        lockedColumns.munition
                          ? 'Стовпець заблоковано замком'
                          : 'Додати ще один засіб ураження до цієї бригади'
                      }
                      className="w-8 h-8 rounded bg-[#222A2D] hover:bg-[#2F3B3F] border border-[#455358] flex items-center justify-center text-[#DCE5D4] shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Col 4: ВІДПРАВЛЕНО (Linked to Row & DB) */}
                <div className="border-l border-[#3D493A] pl-2.5">
                  <LinkedCounterCell
                    dbLabel={`В базі Відправлено (${row.brigade} · ${row.munition || 'засіб не обрано'})`}
                    inputLabel={`Додати до Відправлено (${row.brigade})`}
                    dbTotalValue={dbTotals.dispatched}
                    pendingValue={row.dispatchedSorties}
                    onRowFocus={() => {
                      if (!readOnly) onChangeDraft({ activeRowId: row.id });
                    }}
                    onChangePending={(val) =>
                      updateRow(row.id, {
                        dispatchedSorties: val,
                        dispatchedAmmo: val,
                        sortieTime: formatDateTimeUa(new Date()),
                      })
                    }
                    onTransfer={() => {
                      const amount = row.dispatchedSorties > 0 ? row.dispatchedSorties : 1;
                      if (onRecordStage(row, 'dispatched', amount)) {
                        updateRow(row.id, {
                          dispatchedSorties: 0,
                          dispatchedAmmo: 0,
                          sortieTime: formatDateTimeUa(new Date()),
                        });
                      }
                    }}
                    onRequestDecrement={() => {
                      if (dbTotals.dispatched <= 0) return;
                      const initialAmt =
                        row.dispatchedSorties > 0
                          ? Math.min(row.dispatchedSorties, dbTotals.dispatched)
                          : 1;
                      setPendingDecrement({
                        row,
                        stage: 'dispatched',
                        dbTotal: dbTotals.dispatched,
                        amount: initialAmt,
                        reason: 'Помилковий ввід',
                      });
                    }}
                    transferTitle="Зафіксувати Відправлено в базу"
                    locked={readOnly || lockedColumns.dispatched}
                  />
                </div>

                {/* Col 5: ВЛУЧАННЯ В ЦІЛЬ (Linked to Row & DB) */}
                <div className="border-l border-[#3D493A] pl-2.5">
                  <LinkedCounterCell
                    dbLabel={`В базі Влучання в ціль (${row.brigade} · ${row.munition || 'засіб не обрано'})`}
                    inputLabel={`Додати до Влучання в ціль (${row.brigade})`}
                    dbTotalValue={dbTotals.completed}
                    pendingValue={row.completedSorties}
                    onRowFocus={() => {
                      if (!readOnly) onChangeDraft({ activeRowId: row.id });
                    }}
                    onChangePending={(val) =>
                      updateRow(row.id, {
                        completedSorties: val,
                        completedHits: val,
                      })
                    }
                    onTransfer={() => {
                      const amount = row.completedSorties > 0 ? row.completedSorties : 1;
                      if (onRecordStage(row, 'completed', amount)) {
                        updateRow(row.id, {
                          completedSorties: 0,
                          completedHits: 0,
                          outcome: 'Ціль уражено',
                        });
                      }
                    }}
                    onRequestDecrement={() => {
                      if (dbTotals.completed <= 0) return;
                      const initialAmt =
                        row.completedSorties > 0
                          ? Math.min(row.completedSorties, dbTotals.completed)
                          : 1;
                      setPendingDecrement({
                        row,
                        stage: 'completed',
                        dbTotal: dbTotals.completed,
                        amount: initialAmt,
                        reason: 'Уточнення результату',
                      });
                    }}
                    transferTitle="Зафіксувати Влучання в ціль в базу для цього засобу"
                    locked={readOnly || lockedColumns.completed}
                  />
                </div>

                {/* Col 6: НЕ ВЛУЧАННЯ В ЦІЛЬ (Linked to Row & DB) */}
                <div className="border-l border-[#3D493A] pl-2.5">
                  <LinkedCounterCell
                    dbLabel={`В базі НЕ влучання в ціль (${row.brigade} · ${row.munition || 'засіб не обрано'})`}
                    inputLabel={`Додати до НЕ влучання в ціль (${row.brigade})`}
                    dbTotalValue={dbTotals.missed}
                    pendingValue={row.missedHits || 0}
                    onRowFocus={() => {
                      if (!readOnly) onChangeDraft({ activeRowId: row.id });
                    }}
                    onChangePending={(val) =>
                      updateRow(row.id, {
                        missedHits: val,
                      })
                    }
                    onTransfer={() => {
                      const amount = (row.missedHits || 0) > 0 ? row.missedHits : 1;
                      if (onRecordStage(row, 'missed', amount)) {
                        updateRow(row.id, {
                          missedHits: 0,
                          outcome: 'Повернення БпЛА',
                        });
                      }
                    }}
                    onRequestDecrement={() => {
                      if (dbTotals.missed <= 0) return;
                      const initialAmt =
                        (row.missedHits || 0) > 0
                          ? Math.min(row.missedHits, dbTotals.missed)
                          : 1;
                      setPendingDecrement({
                        row,
                        stage: 'missed',
                        dbTotal: dbTotals.missed,
                        amount: initialAmt,
                        reason: 'Уточнення результату',
                      });
                    }}
                    transferTitle="Зафіксувати НЕ влучання в ціль в базу для цього засобу"
                    locked={readOnly || lockedColumns.missed}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal: відмінусування значення в БД із поміткою коригування */}
      {pendingDecrement && (
        <div
          {...decBackdropProps}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="decrement-stage-modal-title"
        >
          <div
            ref={decDialogRef}
            className="tactical-slate-panel rounded-md w-full max-w-md overflow-hidden shadow-2xl border border-[#613B3E]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
              <div className="flex items-center gap-2 min-w-0">
                <MinusCircle className="w-4 h-4 text-[#F0A4A4] shrink-0" />
                <h3
                  id="decrement-stage-modal-title"
                  className="text-sm font-semibold text-[#E8EFE4] uppercase tracking-wide truncate"
                >
                  Коригування значення в БД
                </h3>
              </div>
              <button
                type="button"
                onClick={closeDecrementModal}
                aria-label="Закрити"
                className="p-1 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const safeAmt = Math.max(
                  1,
                  Math.min(pendingDecrement.dbTotal, Math.round(pendingDecrement.amount || 1))
                );
                const cleanReason = pendingDecrement.reason.trim() || 'Коригування оператором';
                if (
                  onAdjustStage(
                    pendingDecrement.row,
                    pendingDecrement.stage,
                    safeAmt,
                    cleanReason
                  )
                ) {
                  closeDecrementModal();
                }
              }}
              className="p-4 space-y-3 text-xs"
            >
              <div className="bg-[#182027] border border-[#2E3A46] rounded px-3 py-2 space-y-0.5">
                <div className="text-[#E8EFE4] font-semibold">
                  {pendingDecrement.row.brigade} · {pendingDecrement.row.munition}
                </div>
                <div className="text-[11px] text-[#95A8BA]">
                  Показник: <strong className="text-[#DCE6EF]">{STAGE_LABELS[pendingDecrement.stage]}</strong>
                </div>
                <div className="text-[11px] font-mono-tabular text-[#D5A3A3] pt-0.5">
                  У базі зараз: <strong>{pendingDecrement.dbTotal}</strong> → після списання:{' '}
                  <strong>
                    {Math.max(0, pendingDecrement.dbTotal - (pendingDecrement.amount || 0))}
                  </strong>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="decrement-amount-input"
                  className="text-[11px] text-[#8DA0B2] block"
                >
                  Скільки відмінусувати (макс. {pendingDecrement.dbTotal})
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingDecrement((prev) =>
                        prev ? { ...prev, amount: Math.max(1, prev.amount - 1) } : null
                      )
                    }
                    className="w-8 h-8 rounded bg-[#232C34] hover:bg-[#303C47] border border-[#41505E] flex items-center justify-center text-[#E0EAF2] cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    id="decrement-amount-input"
                    type="number"
                    min={1}
                    max={pendingDecrement.dbTotal}
                    value={pendingDecrement.amount}
                    onChange={(e) => {
                      const val = Math.max(
                        1,
                        Math.min(
                          pendingDecrement.dbTotal,
                          parseInt(e.target.value || '1', 10) || 1
                        )
                      );
                      setPendingDecrement((prev) => (prev ? { ...prev, amount: val } : null));
                    }}
                    className="tactical-input rounded px-3 py-1.5 text-sm font-mono-tabular font-semibold text-center w-24"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingDecrement((prev) =>
                        prev
                          ? { ...prev, amount: Math.min(prev.dbTotal, prev.amount + 1) }
                          : null
                      )
                    }
                    className="w-8 h-8 rounded bg-[#232C34] hover:bg-[#303C47] border border-[#41505E] flex items-center justify-center text-[#E0EAF2] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="decrement-reason-input"
                  className="text-[11px] text-[#8DA0B2] block"
                >
                  Примітка / підстава для помітки в базі даних
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CORRECTION_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setPendingDecrement((prev) => (prev ? { ...prev, reason: preset } : null))
                      }
                      className={`px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                        pendingDecrement.reason === preset
                          ? 'bg-[#362426] border-[#824B4F] text-[#F5C6C6]'
                          : 'bg-[#1A2229] border-[#313E4B] text-[#B3C2D0] hover:border-[#4B5E70]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  id="decrement-reason-input"
                  type="text"
                  maxLength={140}
                  required
                  value={pendingDecrement.reason}
                  onChange={(e) =>
                    setPendingDecrement((prev) =>
                      prev ? { ...prev, reason: e.target.value } : null
                    )
                  }
                  placeholder="Вкажіть причину коригування..."
                  className="tactical-input w-full rounded px-2.5 py-1.5 text-xs"
                />
              </div>

              <div className="text-[11px] text-[#C8B282] bg-[#2B2518] border border-[#5E4E2B] rounded px-2.5 py-1.5">
                Запис у базі отримає помітку <strong>[КОРИГУВАННЯ]</strong>, а зміна буде
                зафіксована у журналі подій.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2E3A46]">
                <button
                  type="button"
                  onClick={closeDecrementModal}
                  className="px-3 py-1.5 rounded bg-[#232C34] hover:bg-[#2F3B46] border border-[#41505E] text-[#CBD7E2] text-xs font-medium cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded bg-[#6E2C30] hover:bg-[#84363B] border border-[#A04B50] text-[#FBECEC] text-xs font-semibold cursor-pointer"
                >
                  Відмінусувати (−{pendingDecrement.amount})
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
