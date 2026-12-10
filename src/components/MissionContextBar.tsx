import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Flag,
  Lock,
  LockOpen,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { MissionConfig, TargetStatus } from '../types';
import {
  isPointOutsideElementByMargin,
  ONE_CM_PX,
  useBackdropClose,
} from '../utils/modalBackdrop';

export interface MissionResetOptions {
  clearId: boolean;
  clearName: boolean;
  clearCoords: boolean;
  clearInSector: boolean;
  clearBrigades: boolean;
}

export interface MissionHistoryOption {
  id: string;
  name: string;
  coordinates?: string;
  inSector?: string;
  timestamp?: string;
  isActive?: boolean;
  targetStatus?: TargetStatus;
  brigadesCount?: number;
  sortiesCount?: number;
}

interface MissionContextBarProps {
  mission: MissionConfig;
  brigades: string[];
  missionHistory?: MissionHistoryOption[];
  isCreatingNewMission?: boolean;
  hasOperationalUnsavedChanges?: boolean;
  warnPulseKey?: number;
  canCreateMission?: boolean;
  canEditActiveMission?: boolean;
  canEditCompletedMission?: boolean;
  canCompleteMission?: boolean;
  isViewer?: boolean;
  onSelectMission: (missionId: string) => void;
  onStartNewMission?: () => void;
  onSaveMission: (nextMission: MissionConfig, options?: { isNewCreation?: boolean }) => void;
  onCompleteMission: (status: TargetStatus) => boolean | void;
  onResetAfterStatus: (options: MissionResetOptions) => void;
}

const MGRS_REGEX = /^\d{1,2}[C-HJ-NP-X]\s+[A-HJ-NP-Z]{2}\s+\d{4,5}\s+\d{4,5}$/i;

const TARGET_STATUS_OPTIONS: Array<{
  status: Exclude<TargetStatus, 'Активна'>;
  dotClass: string;
  badgeClass: string;
}> = [
  {
    status: 'Ціль знищено',
    dotClass: 'bg-[#57C96B]',
    badgeClass: 'bg-[#1D3523] border-[#4A7D55] text-[#8EE69E]',
  },
  {
    status: 'Ціль пошкоджено',
    dotClass: 'bg-[#E5B85C]',
    badgeClass: 'bg-[#352C18] border-[#7E642C] text-[#F2CD78]',
  },
  {
    status: 'Ціль подавлено',
    dotClass: 'bg-[#6BA4D8]',
    badgeClass: 'bg-[#1C2C3B] border-[#3F6384] text-[#9ED0F8]',
  },
  {
    status: 'Ціль не уражено',
    dotClass: 'bg-[#EE6C6C]',
    badgeClass: 'bg-[#3A2022] border-[#823F43] text-[#F5A8A8]',
  },
  {
    status: 'Потребує дорозвідки',
    dotClass: 'bg-[#D6A64E]',
    badgeClass: 'bg-[#302819] border-[#735D31] text-[#E9C982]',
  },
  {
    status: 'Місію скасовано',
    dotClass: 'bg-[#8D9DAB]',
    badgeClass: 'bg-[#232B33] border-[#455360] text-[#BCC8D4]',
  },
];

export function normalizeMgrs(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function isMissionConfigActive(mission: MissionConfig): boolean {
  return Boolean(
    mission.locked &&
      mission.id.trim() &&
      mission.name.trim() &&
      mission.coordinates.trim() &&
      (mission.targetStatus || 'Активна') === 'Активна'
  );
}

type PendingMissionSwitch =
  | { type: 'select'; option: MissionHistoryOption }
  | { type: 'new' };

export const MissionContextBar: React.FC<MissionContextBarProps> = ({
  mission,
  brigades,
  missionHistory = [],
  isCreatingNewMission = false,
  hasOperationalUnsavedChanges = false,
  warnPulseKey = 0,
  canCreateMission = true,
  canEditActiveMission = true,
  canEditCompletedMission = true,
  canCompleteMission = true,
  isViewer = false,
  onSelectMission,
  onStartNewMission,
  onSaveMission,
  onCompleteMission,
  onResetAfterStatus,
}) => {
  const initialInSector = typeof mission.inSector === 'string' ? mission.inSector : '';
  const isMissionActive = isMissionConfigActive(mission);
  const currentTargetStatus = mission.targetStatus || 'Активна';
  const isMissionCompleted = currentTargetStatus !== 'Активна';
  const canModifyCurrentMission = isMissionCompleted
    ? canEditCompletedMission
    : isMissionActive
    ? canEditActiveMission
    : canCreateMission;

  const [isEditing, setIsEditing] = useState(
    () => Boolean(canModifyCurrentMission && !mission.locked)
  );
  const [draftId, setDraftId] = useState(mission.id);
  const [draftName, setDraftName] = useState(mission.name);
  const [draftCoords, setDraftCoords] = useState(mission.coordinates);
  const [draftInSector, setDraftInSector] = useState(initialInSector);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showFinishMenu, setShowFinishMenu] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);

  // Dropdown state for ID місії та Назва місії (починаючи з останньої)
  const [showIdDropdown, setShowIdDropdown] = useState(false);
  const [idQueryFilterActive, setIdQueryFilterActive] = useState(false);
  const [showNameDropdown, setShowNameDropdown] = useState(false);
  const [nameQueryFilterActive, setNameQueryFilterActive] = useState(false);

  // Unsaved-changes confirmation modal before switching mission
  const [pendingSwitch, setPendingSwitch] = useState<PendingMissionSwitch | null>(null);

  const finishMenuRef = useRef<HTMLDivElement | null>(null);
  const idFieldRef = useRef<HTMLDivElement | null>(null);
  const nameFieldRef = useRef<HTMLDivElement | null>(null);

  const [pendingResetStatus, setPendingResetStatus] = useState<TargetStatus | null>(null);
  const [resetOpts, setResetOpts] = useState<MissionResetOptions>({
    clearId: true,
    clearName: true,
    clearCoords: true,
    clearInSector: true,
    clearBrigades: false,
  });

  const closeResetModal = () => setPendingResetStatus(null);
  const { dialogRef: resetDialogRef, backdropProps: resetBackdropProps } = useBackdropClose(
    Boolean(pendingResetStatus),
    closeResetModal
  );

  const closeSwitchConfirmModal = () => setPendingSwitch(null);
  const { dialogRef: switchDialogRef, backdropProps: switchBackdropProps } = useBackdropClose(
    Boolean(pendingSwitch),
    closeSwitchConfirmModal
  );

  const effectiveIsEditing = Boolean(canModifyCurrentMission && isEditing);
  const canEditMissionId =
    effectiveIsEditing && canCreateMission && (isCreatingNewMission || !mission.locked);

  const missionInSector = typeof mission.inSector === 'string' ? mission.inSector : '';

  useEffect(() => {
    setDraftId(mission.id);
    setDraftName(mission.name);
    setDraftCoords(mission.coordinates);
    setDraftInSector(missionInSector);
    setIsEditing(canModifyCurrentMission ? !mission.locked : false);
    setValidationError(null);
    setShowIdDropdown(false);
    setShowNameDropdown(false);
  }, [
    mission.id,
    mission.name,
    mission.coordinates,
    missionInSector,
    mission.locked,
    mission.targetStatus,
    canModifyCurrentMission,
  ]);

  // Blink the mission activation button when user edits brigade/munition row with inactive mission
  useEffect(() => {
    if (warnPulseKey <= 0 || isMissionActive || isMissionCompleted || !canModifyCurrentMission) {
      setIsBlinking(false);
      return;
    }
    setIsBlinking(true);
    const timer = window.setTimeout(() => setIsBlinking(false), 2500);
    return () => window.clearTimeout(timer);
  }, [warnPulseKey, isMissionActive, isMissionCompleted, canModifyCurrentMission]);

  useEffect(() => {
    if (!showFinishMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const container = finishMenuRef.current;
      if (!container || container.contains(e.target as Node)) return;
      const menuPopup = container.querySelector('[role="menu"]') as HTMLElement | null;
      const targetEl = menuPopup || container;
      if (isPointOutsideElementByMargin(e.clientX, e.clientY, targetEl, ONE_CM_PX)) {
        setShowFinishMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowFinishMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showFinishMenu]);

  useEffect(() => {
    if (!showIdDropdown && !showNameDropdown) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showIdDropdown && idFieldRef.current && !idFieldRef.current.contains(target)) {
        setShowIdDropdown(false);
      }
      if (showNameDropdown && nameFieldRef.current && !nameFieldRef.current.contains(target)) {
        setShowNameDropdown(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowIdDropdown(false);
        setShowNameDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showIdDropdown, showNameDropdown]);

  // Unique ID options ordered from latest first (active first or chronological order from missionHistory)
  const uniqueIdOptions = useMemo<MissionHistoryOption[]>(() => {
    const map = new Map<string, MissionHistoryOption>();
    for (const item of missionHistory) {
      const cleanId = item.id.trim();
      if (!cleanId) continue;
      const key = cleanId.toUpperCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          ...item,
          id: cleanId,
          name: item.name.trim(),
        });
      } else {
        if (!existing.name && item.name.trim()) existing.name = item.name.trim();
        if (!existing.coordinates && item.coordinates) existing.coordinates = item.coordinates;
        if (!existing.inSector && item.inSector) existing.inSector = item.inSector;
        if (item.isActive) existing.isActive = true;
      }
    }
    return Array.from(map.values());
  }, [missionHistory]);

  // Unique Name options linked to their primary/latest mission ID
  const uniqueNameOptions = useMemo<MissionHistoryOption[]>(() => {
    const map = new Map<string, MissionHistoryOption>();
    for (const item of uniqueIdOptions) {
      const cleanName = item.name.trim();
      if (!cleanName) continue;
      const key = `${cleanName.toLowerCase()}::${item.id.toUpperCase()}`;
      if (!map.has(key)) {
        map.set(key, item);
      }
    }
    return Array.from(map.values());
  }, [uniqueIdOptions]);

  // Active (unfinished) missions for quick-switcher strip
  const activeMissionOptions = useMemo<MissionHistoryOption[]>(() => {
    return uniqueIdOptions.filter((opt) => opt.isActive);
  }, [uniqueIdOptions]);

  const filteredIdOptions = useMemo(() => {
    if (!idQueryFilterActive || !draftId.trim()) return uniqueIdOptions;
    const q = draftId.trim().toLowerCase();
    return uniqueIdOptions.filter(
      (opt) =>
        opt.id.toLowerCase().includes(q) ||
        opt.name.toLowerCase().includes(q) ||
        (opt.inSector || '').toLowerCase().includes(q)
    );
  }, [uniqueIdOptions, idQueryFilterActive, draftId]);

  const filteredNameOptions = useMemo(() => {
    if (!nameQueryFilterActive || !draftName.trim()) return uniqueNameOptions;
    const q = draftName.trim().toLowerCase();
    return uniqueNameOptions.filter(
      (opt) =>
        opt.name.toLowerCase().includes(q) ||
        opt.id.toLowerCase().includes(q) ||
        (opt.inSector || '').toLowerCase().includes(q)
    );
  }, [uniqueNameOptions, nameQueryFilterActive, draftName]);

  const isHeaderDirty = useMemo(() => {
    if (!effectiveIsEditing) return false;
    return (
      draftId.trim().toUpperCase() !== mission.id.trim().toUpperCase() ||
      draftName.trim() !== mission.name.trim() ||
      normalizeMgrs(draftCoords) !== normalizeMgrs(mission.coordinates) ||
      draftInSector.trim() !== missionInSector.trim()
    );
  }, [
    effectiveIsEditing,
    draftId,
    draftName,
    draftCoords,
    draftInSector,
    mission.id,
    mission.name,
    mission.coordinates,
    missionInSector,
  ]);

  const hasAnyUnsavedChanges = isHeaderDirty || hasOperationalUnsavedChanges;

  const executeSwitch = (action: PendingMissionSwitch) => {
    setShowIdDropdown(false);
    setShowNameDropdown(false);
    setValidationError(null);
    if (action.type === 'select') {
      onSelectMission(action.option.id);
    } else {
      onStartNewMission?.();
    }
  };

  const requestSelectOption = (option: MissionHistoryOption) => {
    const isAlreadyShowing =
      !isCreatingNewMission &&
      mission.id.trim().toUpperCase() === option.id.trim().toUpperCase();
    setShowIdDropdown(false);
    setShowNameDropdown(false);
    if (isAlreadyShowing) return;

    if (hasAnyUnsavedChanges) {
      setPendingSwitch({ type: 'select', option });
      return;
    }
    executeSwitch({ type: 'select', option });
  };

  const requestStartNewMission = () => {
    if (!canCreateMission || !onStartNewMission) return;
    if (
      isCreatingNewMission &&
      !draftId.trim() &&
      !draftName.trim() &&
      !draftCoords.trim()
    ) {
      return;
    }
    if (hasAnyUnsavedChanges) {
      setPendingSwitch({ type: 'new' });
      return;
    }
    executeSwitch({ type: 'new' });
  };

  const normalizedDraftCoords = normalizeMgrs(draftCoords);
  const isMgrsValid = MGRS_REGEX.test(normalizedDraftCoords);
  const activeBadgeStyle =
    TARGET_STATUS_OPTIONS.find((opt) => opt.status === currentTargetStatus)?.badgeClass ||
    'bg-[#232B33] border-[#455360] text-[#BCC8D4]';

  const handleLockAndSave = () => {
    if (!canModifyCurrentMission) return;
    const isIdEditable = canCreateMission && (isCreatingNewMission || !mission.locked);
    const cleanId = (isIdEditable ? draftId : mission.id).trim().toUpperCase();
    const cleanName = draftName.trim();
    const cleanCoords = normalizeMgrs(draftCoords);

    if (!cleanId) {
      setValidationError('Вкажіть ID місії (наприклад, EVT-003).');
      return;
    }
    if (!cleanName) {
      setValidationError('Вкажіть назву місії.');
      return;
    }
    if (!MGRS_REGEX.test(cleanCoords)) {
      setValidationError(
        'Введіть координати у форматі MGRS, наприклад: 37T CP 29261 03443'
      );
      return;
    }

    setValidationError(null);
    setShowIdDropdown(false);
    setShowNameDropdown(false);
    onSaveMission(
      {
        ...mission,
        id: cleanId,
        name: cleanName,
        coordinates: cleanCoords,
        inSector: draftInSector.trim(),
        locked: true,
      },
      { isNewCreation: Boolean(isCreatingNewMission || !mission.locked) }
    );
    setIsEditing(false);
  };

  const handleUnlock = () => {
    if (!canModifyCurrentMission) return;
    setValidationError(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setDraftId(mission.id);
    setDraftName(mission.name);
    setDraftCoords(mission.coordinates);
    setDraftInSector(typeof mission.inSector === 'string' ? mission.inSector : '');
    setValidationError(null);
    setShowIdDropdown(false);
    setShowNameDropdown(false);
    setIsEditing(false);
  };

  return (
    <section
      aria-label="Параметри місії"
      className={`tactical-slate-panel rounded px-3 py-2 space-y-2 transition-colors ${
        isBlinking && !isMissionActive && !isMissionCompleted ? 'border-[#C99B3B]' : ''
      }`}
    >
      {/* Quick Active-Mission Switcher Bar */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 pb-1.5 border-b border-[#2C3743]">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#93A4B5] whitespace-nowrap shrink-0">
            Активні місії ({activeMissionOptions.length}):
          </span>
          {activeMissionOptions.length > 0 ? (
            <div
              role="navigation"
              aria-label="Швидке перемикання активних місій"
              className="flex items-center gap-1.5 overflow-x-auto min-w-0 py-0.5"
            >
              {activeMissionOptions.map((opt) => {
                const isSelected =
                  !isCreatingNewMission &&
                  mission.id.trim().toUpperCase() === opt.id.toUpperCase();
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => requestSelectOption(opt)}
                    title={`${opt.id}${opt.name ? ` · ${opt.name}` : ''}${
                      opt.coordinates ? ` · ${opt.coordinates}` : ''
                    }${opt.inSector ? ` · В смузі: ${opt.inSector}` : ''}`}
                    className={`px-2.5 py-1 rounded border text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#233927] border-[#66A86E] text-[#EEF8EF] font-semibold'
                        : 'bg-[#182027] hover:bg-[#222D36] border-[#32404D] text-[#C6D3DF]'
                    }`}
                  >
                    <span
                      className={`font-mono-tabular font-bold ${
                        isSelected ? 'text-[#8EE69E]' : 'text-[#9DB6CE]'
                      }`}
                    >
                      {opt.id}
                    </span>
                    {opt.name && (
                      <span className="max-w-[160px] truncate text-[11px] opacity-90">
                        {opt.name}
                      </span>
                    )}
                    {typeof opt.sortiesCount === 'number' && opt.sortiesCount > 0 && (
                      <span className="font-mono-tabular text-[10px] px-1 py-0.2 rounded bg-[#12181D] border border-[#2D3944] text-[#9BB2A3]">
                        {opt.sortiesCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="text-[11px] text-[#8395A7] truncate">
              Активні місії відсутні — оберіть архівну місію зі списку або створіть нову
            </span>
          )}
        </div>

        {canCreateMission && onStartNewMission && (
          <button
            type="button"
            onClick={requestStartNewMission}
            title="Очистити форму на вашому екрані для створення нової місії"
            className={`px-2.5 py-1 rounded border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              isCreatingNewMission
                ? 'bg-[#2C3B28] border-[#7AA65B] text-[#E6F4DF]'
                : 'bg-[#1F2931] hover:bg-[#293640] border-[#3C4B59] text-[#CBD9E6]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Нова місія</span>
          </button>
        )}
      </div>

      {/* Main Mission Parameter Row */}
      <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5">
        {/* ID місії + випадаючий список усіх місій (для всіх ролей) */}
        <div ref={idFieldRef} className="relative flex items-center gap-1.5 shrink-0">
          <label
            htmlFor="mission-id-input"
            className="text-[11px] font-semibold uppercase tracking-wide text-[#93A4B5] whitespace-nowrap"
          >
            ID місії
          </label>
          <div className="relative flex items-center gap-1">
            <div className="relative">
              <input
                id="mission-id-input"
                type="text"
                value={draftId}
                readOnly={!canEditMissionId}
                onFocus={() => {
                  if (canEditMissionId) {
                    setIdQueryFilterActive(false);
                    if (uniqueIdOptions.length > 0) setShowIdDropdown(true);
                  }
                }}
                onClick={() => {
                  if (canEditMissionId) {
                    setIdQueryFilterActive(false);
                    if (uniqueIdOptions.length > 0) setShowIdDropdown(true);
                  } else if (uniqueIdOptions.length > 0) {
                    setIdQueryFilterActive(false);
                    setShowIdDropdown((v) => !v);
                    setShowNameDropdown(false);
                  }
                }}
                onChange={(e) => {
                  if (!canEditMissionId) return;
                  setDraftId(e.target.value);
                  setIdQueryFilterActive(true);
                  if (uniqueIdOptions.length > 0) setShowIdDropdown(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && effectiveIsEditing) {
                    setShowIdDropdown(false);
                    handleLockAndSave();
                  }
                }}
                placeholder={isMissionActive ? 'EVT-003' : 'ID місії...'}
                title={
                  canEditMissionId
                    ? 'Введіть новий ID або оберіть існуючу місію'
                    : uniqueIdOptions.length > 0
                    ? 'Натисніть, щоб обрати та завантажити іншу місію зі списку'
                    : undefined
                }
                autoComplete="off"
                className={`tactical-input rounded pl-2.5 ${
                  uniqueIdOptions.length > 0 ? 'pr-6 w-32' : 'pr-2.5 w-28'
                } py-1 text-xs font-mono-tabular font-semibold ${
                  canEditMissionId
                    ? 'border-[#7AA65B] text-[#F1F6EB]'
                    : isMissionActive
                    ? 'bg-[#171D23] border-[#426646] text-[#A9DF8A] cursor-pointer'
                    : 'bg-[#171D23] border-[#313D49] text-[#CFD9E3] cursor-pointer'
                }`}
              />
              {uniqueIdOptions.length > 0 && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Показати список ID місій"
                  title="Обрати місію за ID"
                  onClick={() => {
                    setIdQueryFilterActive(false);
                    setShowNameDropdown(false);
                    setShowIdDropdown((v) => !v);
                  }}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-0.5 text-[#9BB094] hover:text-[#EAF3E5] cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      showIdDropdown ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}

              {showIdDropdown && filteredIdOptions.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Список місій за ID"
                  className="absolute left-0 top-full mt-1 z-40 w-80 rounded bg-[#182027] border border-[#4D5D49] shadow-xl py-1"
                >
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#8EA2B4] border-b border-[#2A3540] flex items-center justify-between">
                    <span>Місії підрозділу ({filteredIdOptions.length})</span>
                    <span className="text-[9px] font-normal text-[#7B91A4]">
                      підтягне всі дані
                    </span>
                  </div>
                  <div className="max-h-60 overflow-y-auto divide-y divide-[#232D36]">
                    {filteredIdOptions.map((opt) => {
                      const isCurrent =
                        !isCreatingNewMission &&
                        mission.id.trim().toUpperCase() === opt.id.toUpperCase();
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            requestSelectOption(opt);
                          }}
                          className={`w-full px-2.5 py-1.5 text-left text-xs flex flex-col gap-0.5 transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-[#263B2A] text-[#F1FAF2]'
                              : opt.isActive
                              ? 'bg-[#1B281E] text-[#E6F4E8] hover:bg-[#233627]'
                              : 'text-[#D3DEE7] hover:bg-[#242F39]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`font-mono-tabular font-semibold shrink-0 ${
                                  opt.isActive ? 'text-[#8EE69E]' : 'text-[#BAC8D6]'
                                }`}
                              >
                                {opt.id}
                              </span>
                              {opt.name && (
                                <span className="truncate font-medium text-[#E2ECE0]">
                                  {opt.name}
                                </span>
                              )}
                            </span>
                            {opt.isActive ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#1E3B24] border border-[#4D8E58] text-[9px] font-bold uppercase tracking-wider text-[#7EE88F] shrink-0">
                                активно
                              </span>
                            ) : (
                              opt.targetStatus && (
                                <span className="px-1.5 py-0.5 rounded bg-[#222B33] border border-[#3E4C59] text-[9px] font-medium text-[#A9B9C9] shrink-0">
                                  {opt.targetStatus}
                                </span>
                              )
                            )}
                          </div>
                          <div className="text-[10px] text-[#8FA2B4] truncate font-mono-tabular">
                            {opt.coordinates || 'без координат'}
                            {opt.inSector ? ` · Смуга: ${opt.inSector}` : ''}
                            {typeof opt.brigadesCount === 'number' && opt.brigadesCount > 0
                              ? ` · Бригад: ${opt.brigadesCount}`
                              : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {!effectiveIsEditing && isMissionActive && (
              <span
                title="Місія активна (не завершена)"
                className="px-1.5 py-0.5 rounded bg-[#1E3B24] border border-[#4D8E58] text-[10px] font-bold uppercase tracking-wider text-[#7EE88F] whitespace-nowrap shrink-0"
              >
                активно
              </span>
            )}
          </div>
        </div>

        {/* Назва місії + випадаючий список варіантів (для всіх ролей) */}
        <div
          ref={nameFieldRef}
          className="relative flex items-center gap-1.5 flex-1 min-w-[180px]"
        >
          <label
            htmlFor="mission-name-input"
            className="text-[11px] font-semibold uppercase tracking-wide text-[#93A4B5] whitespace-nowrap"
          >
            Назва місії
          </label>
          <div className="relative flex-1 min-w-0">
            <input
              id="mission-name-input"
              type="text"
              value={draftName}
              readOnly={!effectiveIsEditing}
              onFocus={() => {
                if (effectiveIsEditing) {
                  setNameQueryFilterActive(false);
                  if (uniqueNameOptions.length > 0) setShowNameDropdown(true);
                }
              }}
              onClick={() => {
                if (effectiveIsEditing) {
                  setNameQueryFilterActive(false);
                  if (uniqueNameOptions.length > 0) setShowNameDropdown(true);
                } else if (uniqueNameOptions.length > 0) {
                  setNameQueryFilterActive(false);
                  setShowIdDropdown(false);
                  setShowNameDropdown((v) => !v);
                }
              }}
              onChange={(e) => {
                if (!effectiveIsEditing) return;
                setDraftName(e.target.value);
                setNameQueryFilterActive(true);
                if (uniqueNameOptions.length > 0) setShowNameDropdown(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && effectiveIsEditing) {
                  setShowNameDropdown(false);
                  handleLockAndSave();
                }
              }}
              placeholder={isMissionActive ? 'Назва місії' : 'Назва місії...'}
              title={
                effectiveIsEditing
                  ? 'Редагуйте назву або оберіть існуючу місію зі списку'
                  : uniqueNameOptions.length > 0
                  ? 'Натисніть, щоб обрати місію за назвою'
                  : undefined
              }
              autoComplete="off"
              className={`tactical-input rounded pl-2.5 ${
                uniqueNameOptions.length > 0 ? 'pr-7' : 'pr-2.5'
              } py-1 text-xs font-medium w-full min-w-0 ${
                effectiveIsEditing
                  ? 'border-[#7AA65B] text-[#F1F6EB]'
                  : 'bg-[#171D23] border-[#313D49] text-[#E4ECE2] cursor-pointer'
              }`}
            />
            {uniqueNameOptions.length > 0 && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Показати список назв місій"
                title="Обрати місію за назвою"
                onClick={() => {
                  setNameQueryFilterActive(false);
                  setShowIdDropdown(false);
                  setShowNameDropdown((v) => !v);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[#9BB094] hover:text-[#EAF3E5] cursor-pointer"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showNameDropdown ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}

            {showNameDropdown && filteredNameOptions.length > 0 && (
              <div
                role="listbox"
                aria-label="Список місій за назвою"
                className="absolute left-0 right-0 min-w-[280px] top-full mt-1 z-40 rounded bg-[#182027] border border-[#4D5D49] shadow-xl py-1"
              >
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#8EA2B4] border-b border-[#2A3540] flex items-center justify-between">
                  <span>Місії за назвою ({filteredNameOptions.length})</span>
                  <span className="text-[9px] font-normal text-[#7B91A4]">
                    підтягне всі дані
                  </span>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-[#232D36]">
                  {filteredNameOptions.map((opt) => {
                    const isCurrent =
                      !isCreatingNewMission &&
                      mission.id.trim().toUpperCase() === opt.id.toUpperCase();
                    return (
                      <button
                        key={`${opt.id}-${opt.name}`}
                        type="button"
                        role="option"
                        aria-selected={isCurrent}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          requestSelectOption(opt);
                        }}
                        className={`w-full px-2.5 py-1.5 text-left text-xs flex flex-col gap-0.5 transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#263B2A] text-[#F1FAF2]'
                            : opt.isActive
                            ? 'bg-[#1B281E] text-[#E6F4E8] hover:bg-[#233627]'
                            : 'text-[#D3DEE7] hover:bg-[#242F39]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">{opt.name}</span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono-tabular text-[11px] text-[#9BB0C4]">
                              {opt.id}
                            </span>
                            {opt.isActive ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#1E3B24] border border-[#4D8E58] text-[9px] font-bold uppercase tracking-wider text-[#7EE88F]">
                                активно
                              </span>
                            ) : (
                              opt.targetStatus && (
                                <span className="px-1.5 py-0.5 rounded bg-[#222B33] border border-[#3E4C59] text-[9px] text-[#A9B9C9]">
                                  {opt.targetStatus}
                                </span>
                              )
                            )}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#8FA2B4] truncate font-mono-tabular">
                          {opt.coordinates || 'без координат'}
                          {opt.inSector ? ` · Смуга: ${opt.inSector}` : ''}
                          {typeof opt.brigadesCount === 'number' && opt.brigadesCount > 0
                            ? ` · Бригад: ${opt.brigadesCount}`
                            : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Координати MGRS */}
        <div className="flex items-center gap-1.5 shrink-0">
          <label
            htmlFor="mission-coords-input"
            className="text-[11px] font-semibold uppercase tracking-wide text-[#93A4B5] flex items-center gap-1 whitespace-nowrap"
          >
            <MapPin className="w-3 h-3 text-[#8FC17E]" />
            <span>Координати</span>
          </label>
          <div
            className={`w-7 h-7 rounded border flex items-center justify-center shrink-0 ${
              effectiveIsEditing
                ? 'bg-[#283625] border-[#7AA65B] text-[#A9DF8A]'
                : 'bg-[#1C2327] border-[#4A594B] text-[#A2C894]'
            }`}
            title={
              effectiveIsEditing
                ? 'Редагування дозволено'
                : isViewer
                ? 'Скорочені координати (режим спостерігача)'
                : 'Координати зафіксовані'
            }
          >
            {effectiveIsEditing ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          </div>
          <input
            id="mission-coords-input"
            type="text"
            value={draftCoords}
            disabled={!effectiveIsEditing}
            onChange={(e) => setDraftCoords(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && effectiveIsEditing) handleLockAndSave();
            }}
            placeholder={isMissionActive ? '37T CP 29261 03443' : 'Координати...'}
            title={
              effectiveIsEditing
                ? isMgrsValid
                  ? 'Формат MGRS коректний'
                  : 'Формат: 37T CP 29261 03443'
                : isViewer
                ? 'Спостерігач бачить скорочений квадрат координат'
                : 'Статичні координати позиції'
            }
            className={`tactical-input rounded px-2.5 py-1 text-xs font-mono-tabular font-semibold tracking-wide w-44 ${
              effectiveIsEditing
                ? isMgrsValid
                  ? 'border-[#7AA65B] text-[#F1F6EB]'
                  : 'border-[#C99B3B] text-[#F5D36C]'
                : 'bg-[#171D23] border-[#313D49] text-[#CBE7BD] cursor-not-allowed'
            }`}
          />
        </div>

        {/* Поле «В смузі» */}
        <div className="flex items-center gap-1.5 shrink-0">
          <label
            htmlFor="mission-in-sector-input"
            className="text-[11px] font-semibold uppercase tracking-wide text-[#93A4B5] whitespace-nowrap"
          >
            В смузі
          </label>
          <input
            id="mission-in-sector-input"
            type="text"
            list="mission-in-sector-brigades"
            value={draftInSector}
            disabled={!effectiveIsEditing}
            maxLength={100}
            onChange={(e) => setDraftInSector(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && effectiveIsEditing) handleLockAndSave();
            }}
            placeholder="Бригада..."
            title="В смузі якої бригади проводиться місія"
            className={`tactical-input rounded px-2.5 py-1 text-xs font-semibold w-28 ${
              effectiveIsEditing
                ? 'border-[#7AA65B] text-[#F1F6EB]'
                : 'bg-[#171D23] border-[#313D49] text-[#A9DF8A] cursor-not-allowed'
            }`}
          />
          <datalist id="mission-in-sector-brigades">
            {brigades.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>

        {/* Action Buttons + Завершити місію */}
        <div className="flex items-center gap-1.5 shrink-0">
          {canModifyCurrentMission &&
            (!effectiveIsEditing ? (
              <button
                type="button"
                onClick={handleUnlock}
                className={`px-2.5 py-1 rounded bg-[#232B27] hover:bg-[#2F3B33] border border-[#6A5E36] text-xs font-medium text-[#E2CF8B] flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isBlinking && !isMissionActive ? 'tactical-attn-blink' : ''
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Змінити</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleLockAndSave}
                  className={`tactical-btn-olive px-3 py-1 rounded text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    isBlinking && !isMissionActive ? 'tactical-attn-blink' : ''
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Зафіксувати</span>
                </button>
                {mission.locked && (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="px-2 py-1 rounded bg-[#232A2E] hover:bg-[#2F383D] border border-[#44515A] text-xs text-[#C6D2DC] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Скасувати</span>
                  </button>
                )}
              </>
            ))}

          {!isViewer && !isMissionActive && !isMissionCompleted && !canCreateMission && (
            <span
              title="Створення та запуск нової місії доступні лише адміністратору"
              className="px-2 py-1 rounded bg-[#20272E] border border-[#384654] text-[11px] text-[#9FB2C4] whitespace-nowrap"
            >
              Очікує створення адміністратором
            </span>
          )}

          {isMissionCompleted && (
            <span
              title={
                mission.completedAt
                  ? `Завершено: ${mission.completedAt}`
                  : 'Статус цілі за підсумком місії'
              }
              className={`px-2 py-1 rounded border text-xs font-semibold whitespace-nowrap ${activeBadgeStyle}`}
            >
              {currentTargetStatus}
            </span>
          )}

          {canCompleteMission && mission.id.trim() && mission.locked && (
            <div ref={finishMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={showFinishMenu}
                onClick={() => setShowFinishMenu((v) => !v)}
                className={`px-2.5 py-1 rounded border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  isMissionCompleted
                    ? 'bg-[#25313D] hover:bg-[#31404F] border-[#435669] text-[#E0EBF5]'
                    : 'tactical-btn-olive'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{isMissionCompleted ? 'Статус цілі' : 'Завершити місію'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showFinishMenu ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showFinishMenu && (
                <div
                  role="menu"
                  aria-label="Варіанти статусу цілі"
                  className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded bg-[#1B2227] border border-[#4D5D49] shadow-xl py-1"
                >
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8EA0B0] border-b border-[#2B353F]">
                    Оберіть статус цілі
                  </div>
                  <div className="divide-y divide-[#252E36]">
                    {TARGET_STATUS_OPTIONS.map((opt) => {
                      const isSelected = currentTargetStatus === opt.status;
                      return (
                        <button
                          key={opt.status}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const applied = onCompleteMission(opt.status);
                            setShowFinishMenu(false);
                            if (applied !== false && opt.status !== currentTargetStatus) {
                              setResetOpts({
                                clearId: true,
                                clearName: true,
                                clearCoords: true,
                                clearInSector: true,
                                clearBrigades: false,
                              });
                              setPendingResetStatus(opt.status);
                            }
                          }}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#2C3728] text-[#EFF5EA] font-semibold'
                              : 'text-[#D3DEE7] hover:bg-[#25303A]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dotClass}`} />
                            <span className="truncate">{opt.status}</span>
                          </span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-[#8EE69E] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  {isMissionCompleted && (
                    <div className="border-t border-[#323E4A] mt-1 pt-1 px-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const applied = onCompleteMission('Активна');
                          setShowFinishMenu(false);
                          if (applied !== false) {
                            setResetOpts({
                              clearId: false,
                              clearName: false,
                              clearCoords: false,
                              clearInSector: false,
                              clearBrigades: false,
                            });
                            setPendingResetStatus('Активна');
                          }
                        }}
                        className="w-full px-2 py-1.5 rounded text-left text-xs text-[#A7C4DF] hover:bg-[#24303B] flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Відновити місію (Активна)</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {validationError && (
        <div className="text-xs text-[#F4A6A6] bg-[#362124] border border-[#753B40] rounded px-2.5 py-1">
          {validationError}
        </div>
      )}

      {/* Modal: підтвердження перед заміною незбережених даних */}
      {pendingSwitch && (
        <div
          {...switchBackdropProps}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mission-switch-confirm-title"
        >
          <div
            ref={switchDialogRef}
            className="tactical-slate-panel rounded-md w-full max-w-md overflow-hidden shadow-2xl border border-[#735D31]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#E5B85C] shrink-0" />
                <h3
                  id="mission-switch-confirm-title"
                  className="text-sm font-semibold text-[#E8EFE4] uppercase tracking-wide truncate"
                >
                  Є незбережені дані на панелі
                </h3>
              </div>
              <button
                type="button"
                onClick={closeSwitchConfirmModal}
                aria-label="Закрити"
                className="p-1 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="text-[#C5D2DE] leading-relaxed">
                Перед переходом до{' '}
                {pendingSwitch.type === 'new' ? (
                  <strong className="text-[#F0F6EC]">створення нової місії</strong>
                ) : (
                  <strong className="text-[#F0F6EC]">
                    місії {pendingSwitch.option.id}
                    {pendingSwitch.option.name ? ` («${pendingSwitch.option.name}»)` : ''}
                  </strong>
                )}{' '}
                ви маєте непередані в базу зміни поточної картки:
              </div>

              <ul className="space-y-1 bg-[#182027] border border-[#2E3A46] rounded px-3 py-2 text-[11px] text-[#D8E2EC]">
                {isHeaderDirty && (
                  <li>• Не зафіксовані правки в параметрах місії (кнопка «Зафіксувати»).</li>
                )}
                {hasOperationalUnsavedChanges && (
                  <li>
                    • Не занесені до бази значення або зміни рядків на панелі екіпажів і засобів.
                  </li>
                )}
              </ul>

              <div className="text-[11px] text-[#98AAB9]">
                Вже занесені до бази вильоти та події залишаться збереженими, а непередані чернетки на панелі буде замінено.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2E3A46]">
                <button
                  type="button"
                  onClick={closeSwitchConfirmModal}
                  className="px-3 py-1.5 rounded bg-[#232C34] hover:bg-[#2F3B46] border border-[#41505E] text-[#CBD7E2] text-xs font-medium cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const action = pendingSwitch;
                    setPendingSwitch(null);
                    executeSwitch(action);
                  }}
                  className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer"
                >
                  {pendingSwitch.type === 'new'
                    ? 'Почати нову місію'
                    : 'Завантажити обрану місію'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: вибір полів для анулювання після зміни статусу місії */}
      {pendingResetStatus && (
        <div
          {...resetBackdropProps}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mission-reset-modal-title"
        >
          <div
            ref={resetDialogRef}
            className="tactical-slate-panel rounded-md w-full max-w-md overflow-hidden shadow-2xl border border-[#445360]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
              <div className="flex items-center gap-2 min-w-0">
                <Trash2 className="w-4 h-4 text-[#E5B85C] shrink-0" />
                <h3
                  id="mission-reset-modal-title"
                  className="text-sm font-semibold text-[#E8EFE4] uppercase tracking-wide truncate"
                >
                  Анулювання параметрів місії
                </h3>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                aria-label="Закрити"
                className="p-1 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="text-[#C5D2DE] leading-relaxed">
                Статус місії змінено на{' '}
                <strong className="text-[#F0F6EC]">«{pendingResetStatus}»</strong>. Оберіть, які
                дані потрібно анулювати для підготовки наступної роботи (записи в реєстрі вильотів
                та журналі подій залишаться збереженими):
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#8EA0B2]">
                <span>Параметри для очищення:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setResetOpts({
                        clearId: true,
                        clearName: true,
                        clearCoords: true,
                        clearInSector: true,
                        clearBrigades: true,
                      })
                    }
                    className="text-[#9FD37D] hover:underline cursor-pointer"
                  >
                    Обрати все
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      setResetOpts({
                        clearId: false,
                        clearName: false,
                        clearCoords: false,
                        clearInSector: false,
                        clearBrigades: false,
                      })
                    }
                    className="text-[#A5B6C6] hover:underline cursor-pointer"
                  >
                    Зняти все
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {[
                  {
                    key: 'clearId' as const,
                    label: 'ID місії',
                    preview: mission.id || 'порожньо',
                  },
                  {
                    key: 'clearName' as const,
                    label: 'Назва місії',
                    preview: mission.name || 'порожньо',
                  },
                  {
                    key: 'clearCoords' as const,
                    label: 'Координати',
                    preview: mission.coordinates || 'порожньо',
                  },
                  {
                    key: 'clearInSector' as const,
                    label: 'В смузі (бригада)',
                    preview:
                      typeof mission.inSector === 'string' && mission.inSector.trim()
                        ? mission.inSector
                        : 'порожньо',
                  },
                  {
                    key: 'clearBrigades' as const,
                    label: 'Обрані бригади',
                    preview: 'Очистити активні рядки бригад на головній панелі',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-start gap-2.5 rounded border px-3 py-2 cursor-pointer transition-colors ${
                      resetOpts[item.key]
                        ? 'bg-[#263226] border-[#668455] text-[#EDF5E8]'
                        : 'bg-[#182027] border-[#2E3A46] text-[#B8C6D3] hover:border-[#465768]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={resetOpts[item.key]}
                      onChange={(e) =>
                        setResetOpts((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="mt-0.5 accent-[#7AA65B] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{item.label}</div>
                      <div className="text-[11px] text-[#8FA2B4] truncate">{item.preview}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2E3A46]">
                <button
                  type="button"
                  onClick={closeResetModal}
                  className="px-3 py-1.5 rounded bg-[#232C34] hover:bg-[#2F3B46] border border-[#41505E] text-[#CBD7E2] text-xs font-medium cursor-pointer"
                >
                  Залишити без змін
                </button>
                <button
                  type="button"
                  disabled={
                    !resetOpts.clearId &&
                    !resetOpts.clearName &&
                    !resetOpts.clearCoords &&
                    !resetOpts.clearInSector &&
                    !resetOpts.clearBrigades
                  }
                  onClick={() => {
                    onResetAfterStatus(resetOpts);
                    closeResetModal();
                  }}
                  className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Анулювати обране
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
