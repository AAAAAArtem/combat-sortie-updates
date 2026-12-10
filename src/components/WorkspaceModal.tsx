import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  HardDrive,
  ImagePlus,
  KeyRound,
  LogOut,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  Save,
  Shield,
  Trash2,
  UploadCloud,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  EmailInviteRecord,
  EventLogEntry,
  InviteCodeRecord,
  SortieRecord,
  UserMembership,
  WorkspaceDocument,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';
import {
  createEmailInvite,
  createInviteCode,
  deleteInviteCode,
  formatFirestoreErrorForUser,
  removeWorkspaceMember,
  revokeEmailInvite,
  subscribeWorkspaceEmailInvites,
  subscribeWorkspaceInviteCodes,
  subscribeWorkspaceMembers,
  toggleInviteCode,
  updateMemberRole,
} from '../services/firestoreService';
import { useBackdropClose } from '../utils/modalBackdrop';
import { processChevronImageFile } from '../utils/imageResize';
import { AdminDatabaseEditor } from './AdminDatabaseEditor';
import { GoogleSignInButton } from './GoogleSignInButton';

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  admin: 'Адміністратор',
  operator: 'Оператор',
  viewer: 'Спостерігач',
};

const ROLE_HINTS: Record<WorkspaceRole, string> = {
  admin:
    'Створення і завершення місій, редагування завершених місій, управління учасниками та налаштування',
  operator:
    'Робота і редагування лише активних місій, облік вильотів та всі вкладки (без створення/завершення місій)',
  viewer:
    'Лише перегляд активних і завершених місій, статистики та складу підрозділу (скорочені координати)',
};

interface WorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  isLoggingIn: boolean;
  onGoogleLogin: () => Promise<void>;
  onGoogleLogout: () => Promise<void>;
  memberships: UserMembership[];
  incomingInvites: EmailInviteRecord[];
  activeWorkspaceId: string | null;
  activeWorkspace: WorkspaceDocument | null;
  activeRole: WorkspaceRole | null;
  onSelectWorkspace: (workspaceId: string | null) => void;
  onCreateWorkspace: (name: string, code: string, description: string) => Promise<void>;
  onAcceptInvite: (invite: EmailInviteRecord) => Promise<void>;
  onRedeemCode: (code: string) => Promise<void>;
  hasLocalDataToMigrate: boolean;
  onOpenMigrationModal: () => void;
  chevronDataUrl: string | null;
  canEditChevron: boolean;
  onSaveChevron: (dataUrl: string | null) => Promise<void>;
  initialTab?: WorkspaceModalTab;
  unitProfile: {
    name: string;
    code: string;
    description: string;
    dutyOfficer: string;
  };
  canEditUnitDetails: boolean;
  canEditDutyOfficer: boolean;
  onSaveUnitProfile: (patch: {
    name: string;
    code: string;
    description: string;
    dutyOfficer: string;
  }) => Promise<void>;
  sorties: SortieRecord[];
  events: EventLogEntry[];
  brigades: string[];
  crews: string[];
  munitions: string[];
  initialEditSortieId?: string | null;
  onClearInitialEditSortie?: () => void;
  onAdminUpdateSortie: (record: SortieRecord) => Promise<void>;
  onAdminDeleteSortie: (sortieId: string) => Promise<void>;
  onAdminUpdateEvent: (entry: EventLogEntry) => Promise<void>;
  onAdminDeleteEvent: (eventId: string) => Promise<void>;
  onAdminClearEvents: () => Promise<void>;
  onAdminUpdateDictionaries: (patch: {
    brigades?: string[];
    crews?: string[];
    munitions?: string[];
  }) => Promise<void>;
}

export type WorkspaceModalTab = 'profile' | 'spaces' | 'members' | 'invites' | 'database';

function formatExpiry(ms: number): string {
  if (!ms) return '—';
  const diff = ms - Date.now();
  if (diff <= 0) return 'Прострочено';
  const hours = Math.floor(diff / 3600000);
  if (hours < 24) return `${Math.max(1, hours)} год`;
  const days = Math.ceil(hours / 24);
  return `${days} дн.`;
}

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({
  isOpen,
  onClose,
  user,
  isLoggingIn,
  onGoogleLogin,
  onGoogleLogout,
  memberships,
  incomingInvites,
  activeWorkspaceId,
  activeWorkspace,
  activeRole,
  onSelectWorkspace,
  onCreateWorkspace,
  onAcceptInvite,
  onRedeemCode,
  hasLocalDataToMigrate,
  onOpenMigrationModal,
  chevronDataUrl,
  canEditChevron,
  onSaveChevron,
  initialTab = 'spaces',
  unitProfile,
  canEditUnitDetails,
  canEditDutyOfficer,
  onSaveUnitProfile,
  sorties,
  events,
  brigades,
  crews,
  munitions,
  initialEditSortieId,
  onClearInitialEditSortie,
  onAdminUpdateSortie,
  onAdminDeleteSortie,
  onAdminUpdateEvent,
  onAdminDeleteEvent,
  onAdminClearEvents,
  onAdminUpdateDictionaries,
}) => {
  const { dialogRef, backdropProps } = useBackdropClose(isOpen, onClose);
  const [tab, setTab] = useState<WorkspaceModalTab>(initialTab);
  const chevronInputRef = useRef<HTMLInputElement | null>(null);
  const [isSavingChevron, setIsSavingChevron] = useState(false);

  // Unit profile cabinet form state
  const [editUnitName, setEditUnitName] = useState(unitProfile.name);
  const [editUnitCode, setEditUnitCode] = useState(unitProfile.code);
  const [editUnitDesc, setEditUnitDesc] = useState(unitProfile.description);
  const [editDutyOfficer, setEditDutyOfficer] = useState(unitProfile.dutyOfficer);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    setEditUnitName(unitProfile.name);
    setEditUnitCode(unitProfile.code);
    setEditUnitDesc(unitProfile.description);
    setEditDutyOfficer(unitProfile.dutyOfficer);
  }, [unitProfile.name, unitProfile.code, unitProfile.description, unitProfile.dutyOfficer, isOpen]);

  const isProfileDirty =
    editUnitName.trim() !== unitProfile.name.trim() ||
    editUnitCode.trim().toUpperCase() !== unitProfile.code.trim().toUpperCase() ||
    editUnitDesc.trim() !== unitProfile.description.trim() ||
    editDutyOfficer.trim() !== unitProfile.dutyOfficer.trim();

  const handleSaveUnitProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (canEditUnitDetails && editUnitName.trim().length < 2) {
      setError('Назва підрозділу має містити щонайменше 2 символи.');
      return;
    }
    if (canEditUnitDetails && editUnitCode.trim().length < 2) {
      setError('Код або позивний підрозділу має містити щонайменше 2 символи.');
      return;
    }
    setIsSavingProfile(true);
    try {
      await onSaveUnitProfile({
        name: editUnitName.trim(),
        code: editUnitCode.trim().toUpperCase(),
        description: editUnitDesc.trim(),
        dutyOfficer: editDutyOfficer.trim() || unitProfile.dutyOfficer,
      });
      setNotice('Відомості підрозділу збережено.');
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Create workspace form
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Join by code form
  const [joinCode, setJoinCode] = useState('');
  const [isJoining, setIsJoining] = useState(false);

  // Live admin/member lists (only subscribed while modal is open!)
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [emailInvites, setEmailInvites] = useState<EmailInviteRecord[]>([]);
  const [inviteCodes, setInviteCodes] = useState<InviteCodeRecord[]>([]);

  // Invite creation states
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteEmailRole, setInviteEmailRole] = useState<WorkspaceRole>('operator');
  const [inviteEmailDays, setInviteEmailDays] = useState(7);
  const [isSendingInvite, setIsSendingInvite] = useState(false);

  const [codeRole, setCodeRole] = useState<WorkspaceRole>('operator');
  const [codeMaxUses, setCodeMaxUses] = useState(5);
  const [codeHours, setCodeHours] = useState(72);
  const [isGeneratingCode, setIsGeneratingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Feedback
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const isAdmin = activeRole === 'admin';

  useEffect(() => {
    if (!isOpen || !user || !activeWorkspaceId) {
      setMembers([]);
      return;
    }
    if (tab !== 'members') return;
    return subscribeWorkspaceMembers(
      activeWorkspaceId,
      (rows) => setMembers(rows),
      (err) => setError(formatFirestoreErrorForUser(err))
    );
  }, [isOpen, user, activeWorkspaceId, tab]);

  useEffect(() => {
    if (!isOpen || !user || !activeWorkspaceId || !isAdmin || tab !== 'invites') {
      setEmailInvites([]);
      setInviteCodes([]);
      return;
    }
    const unsubEmail = subscribeWorkspaceEmailInvites(activeWorkspaceId, setEmailInvites);
    const unsubCodes = subscribeWorkspaceInviteCodes(activeWorkspaceId, setInviteCodes);
    return () => {
      unsubEmail();
      unsubCodes();
    };
  }, [isOpen, user, activeWorkspaceId, isAdmin, tab]);

  useEffect(() => {
    if (!isAdmin && (tab === 'invites' || tab === 'database')) {
      setTab('spaces');
    }
  }, [isAdmin, tab]);

  if (!isOpen) return null;

  const adminCount = members.filter((m) => m.role === 'admin').length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsCreating(true);
    try {
      await onCreateWorkspace(newName.trim(), newCode.trim().toUpperCase(), newDesc.trim());
      setNewName('');
      setNewCode('');
      setNewDesc('');
      setNotice('Новий ізольований простір підрозділу створено й активовано.');
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsCreating(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setError(null);
    setNotice(null);
    setIsJoining(true);
    try {
      await onRedeemCode(joinCode.trim());
      setJoinCode('');
      setNotice('Ви успішно приєдналися до простору підрозділу.');
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsJoining(false);
    }
  };

  const handleAccept = async (inv: EmailInviteRecord) => {
    setError(null);
    setNotice(null);
    setBusyActionId(inv.id);
    try {
      await onAcceptInvite(inv);
      setNotice(`Запрошення до «${inv.workspaceName}» прийнято.`);
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeWorkspace) return;
    setError(null);
    setNotice(null);
    setIsSendingInvite(true);
    try {
      await createEmailInvite(
        user,
        { id: activeWorkspace.id, name: activeWorkspace.name, code: activeWorkspace.code },
        inviteEmail,
        inviteEmailRole,
        inviteEmailDays
      );
      setNotice(`Запрошення для ${inviteEmail.trim().toLowerCase()} створено.`);
      setInviteEmail('');
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleGenerateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeWorkspace) return;
    setError(null);
    setNotice(null);
    setIsGeneratingCode(true);
    try {
      const code = await createInviteCode(
        user,
        { id: activeWorkspace.id, name: activeWorkspace.name, code: activeWorkspace.code },
        codeRole,
        codeMaxUses,
        codeHours
      );
      await navigator.clipboard?.writeText(code).catch(() => {});
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 2500);
      setNotice(`Код ${code} створено та скопійовано в буфер обміну.`);
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsGeneratingCode(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    await navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 2000);
  };

  const handleRoleChange = async (member: WorkspaceMember, nextRole: WorkspaceRole) => {
    if (!activeWorkspace) return;
    if (member.role === 'admin' && nextRole !== 'admin' && adminCount <= 1) {
      setError('У підрозділі має залишатися щонайменше один адміністратор.');
      return;
    }
    setError(null);
    setBusyActionId(member.uid);
    try {
      await updateMemberRole(
        activeWorkspace.id,
        activeWorkspace.name,
        activeWorkspace.code,
        member.uid,
        nextRole
      );
      setNotice(`Роль ${member.displayName} змінено на «${ROLE_LABELS[nextRole]}».`);
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMember) => {
    if (!activeWorkspace) return;
    if (member.role === 'admin' && adminCount <= 1) {
      setError('Неможливо видалити останнього адміністратора підрозділу.');
      return;
    }
    setError(null);
    setBusyActionId(member.uid);
    try {
      await removeWorkspaceMember(activeWorkspace.id, member.uid);
      if (user && member.uid === user.uid) {
        onSelectWorkspace(null);
      }
      setNotice(`Доступ для ${member.displayName} відкликано.`);
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleChevronFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setIsSavingChevron(true);
    try {
      const processed = await processChevronImageFile(file);
      await onSaveChevron(processed);
      setNotice('Шеврон підрозділу оновлено — він відображається на головному екрані.');
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingChevron(false);
    }
  };

  const handleRemoveChevron = async () => {
    setError(null);
    setNotice(null);
    setIsSavingChevron(true);
    try {
      await onSaveChevron(null);
      setNotice('Шеврон підрозділу видалено.');
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingChevron(false);
    }
  };

  return (
    <div
      {...backdropProps}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-modal-title"
    >
      <div
        ref={dialogRef}
        className="tactical-slate-panel rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-5 h-5 text-[#90B77D] shrink-0" />
            <div className="min-w-0">
              <h3
                id="workspace-modal-title"
                className="text-sm sm:text-base font-semibold text-[#E8EFE4] tracking-wide uppercase truncate"
              >
                База даних підрозділу (Firestore) та доступ
              </h3>
              <div className="text-[11px] text-[#8DA0B2] truncate">
                {activeWorkspace && activeRole
                  ? `${activeWorkspace.name} · ${activeWorkspace.code} · ${ROLE_LABELS[activeRole]}`
                  : 'Автономний локальний режим (дані лише на цьому ПК)'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="p-1.5 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation tabs */}
        <div className="px-4 pt-2 border-b border-[#2D3844] bg-[#182027] flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setTab('profile');
              setError(null);
            }}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              tab === 'profile'
                ? 'border-[#88A96B] text-[#E8EFE4]'
                : 'border-transparent text-[#8DA0B2] hover:text-[#D5E1EC]'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Кабінет підрозділу</span>
          </button>
          {user && (
            <button
              type="button"
              onClick={() => {
                setTab('spaces');
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                tab === 'spaces'
                  ? 'border-[#88A96B] text-[#E8EFE4]'
                  : 'border-transparent text-[#8DA0B2] hover:text-[#D5E1EC]'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Мої підрозділи ({memberships.length})</span>
              {incomingInvites.length > 0 && (
                <span className="text-[#9FD37D] font-mono-tabular">+{incomingInvites.length}</span>
              )}
            </button>
          )}
          {user && activeWorkspaceId && (
              <button
                type="button"
                onClick={() => {
                  setTab('members');
                  setError(null);
                }}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                  tab === 'members'
                    ? 'border-[#88A96B] text-[#E8EFE4]'
                    : 'border-transparent text-[#8DA0B2] hover:text-[#D5E1EC]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Учасники</span>
              </button>
            )}
          {user && activeWorkspaceId && isAdmin && (
            <button
              type="button"
              onClick={() => {
                setTab('invites');
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                tab === 'invites'
                  ? 'border-[#88A96B] text-[#E8EFE4]'
                  : 'border-transparent text-[#8DA0B2] hover:text-[#D5E1EC]'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Запрошення та коди</span>
            </button>
          )}
          {user && activeWorkspaceId && isAdmin && (
            <button
              type="button"
              onClick={() => {
                setTab('database');
                setError(null);
                setNotice(null);
              }}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                tab === 'database'
                  ? 'border-[#88A96B] text-[#E8EFE4]'
                  : 'border-transparent text-[#8DA0B2] hover:text-[#D5E1EC]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Редагування БД</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* Account card */}
          <div className="bg-[#1A2128] border border-[#303D4A] rounded p-3.5 flex flex-wrap items-center justify-between gap-3">
            {user ? (
              <>
                <div className="min-w-0">
                  <div className="text-[11px] text-[#8DA0B2]">Обліковий запис Firebase Auth</div>
                  <div className="text-sm font-semibold text-[#E8EFE4] truncate">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-[11px] text-[#7DD488] truncate">
                    {user.email} · Офлайн-кеш IndexedDB активний
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeWorkspaceId && activeRole && activeRole !== 'viewer' && hasLocalDataToMigrate && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMigrationModal();
                      }}
                      className="px-2.5 py-1.5 rounded bg-[#273428] hover:bg-[#314232] border border-[#4E6B4F] text-[#CBE6C6] font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>Перенести локальні дані</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onGoogleLogout}
                    className="px-2.5 py-1.5 rounded bg-[#262F38] hover:bg-[#343F4B] border border-[#3E4B58] text-[#C9D6E2] flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Вийти</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="max-w-lg">
                  <div className="text-sm font-semibold text-[#E8EFE4]">
                    Увійдіть для роботи зі спільною базою Firestore
                  </div>
                  <p className="text-[#9AB0C4] mt-0.5 leading-relaxed">
                    Після входу через Google ви зможете створити ізольований простір для свого
                    підрозділу, приєднатися за кодом чи email-запрошенням та синхронізувати дані між
                    ПК у реальному часі (з офлайн-кешуванням).
                  </p>
                </div>
                <GoogleSignInButton onClick={onGoogleLogin} disabled={isLoggingIn} />
              </>
            )}
          </div>

          {error && (
            <div className="bg-[#341E20] border border-[#7E3C40] rounded px-3 py-2 text-[#F5B4B4]">
              {error}
            </div>
          )}
          {notice && (
            <div className="bg-[#1F3122] border border-[#497350] rounded px-3 py-2 text-[#B7E3BD]">
              {notice}
            </div>
          )}

          {/* Кабінет підрозділу: шеврон + редагування відомостей підрозділу */}
          {(!user || tab === 'profile' || tab === 'spaces') && (
            <section className="bg-[#182027] border border-[#2F3B47] rounded p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded border border-[#405044] bg-[#12181D] flex items-center justify-center overflow-hidden shrink-0">
                  {chevronDataUrl ? (
                    <img
                      src={chevronDataUrl}
                      alt="Шеврон підрозділу"
                      className="w-full h-full object-contain p-0.5"
                    />
                  ) : (
                    <Shield className="w-6 h-6 text-[#6E8168]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider text-[#8EA2B4] font-semibold">
                    Профіль підрозділу · Шеврон
                  </div>
                  <div className="text-sm font-semibold text-[#E8EFE4] truncate">
                    {activeWorkspace
                      ? `${activeWorkspace.name} (${activeWorkspace.code})`
                      : 'Локальний профіль (цей ПК)'}
                  </div>
                  <div className="text-[11px] text-[#8DA0B2]">
                    {canEditChevron
                      ? 'PNG, JPG, WebP або SVG (до 5 МБ). Відображається біля заголовку «Кабінет чергового битви».'
                      : 'Змінювати шеврон у спільному просторі може лише адміністратор підрозділу.'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={chevronInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleChevronFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={!canEditChevron || isSavingChevron}
                  onClick={() => chevronInputRef.current?.click()}
                  className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>
                    {isSavingChevron
                      ? 'Збереження…'
                      : chevronDataUrl
                      ? 'Змінити шеврон'
                      : 'Завантажити шеврон'}
                  </span>
                </button>
                {chevronDataUrl && canEditChevron && (
                  <button
                    type="button"
                    disabled={isSavingChevron}
                    onClick={handleRemoveChevron}
                    title="Видалити шеврон"
                    className="px-2.5 py-1.5 rounded bg-[#2C1F21] hover:bg-[#41282B] border border-[#61393C] text-[#EEA8A8] text-xs flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Прибрати</span>
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Форма редагування відомостей підрозділу (вкладка «Кабінет підрозділу» або офлайн-режим) */}
          {(tab === 'profile' || !user) && (
            <form
              onSubmit={handleSaveUnitProfileSubmit}
              className="bg-[#182027] border border-[#2F3B47] rounded p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A3541] pb-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#9BB095] font-semibold">
                    Кабінет підрозділу · Відомості
                  </div>
                  <div className="text-[11px] text-[#8DA0B2] mt-0.5">
                    {activeWorkspace
                      ? canEditUnitDetails
                        ? 'Зміни синхронізуються для всіх учасників підрозділу в реальному часі.'
                        : canEditDutyOfficer
                        ? 'Оператор може змінювати лише чергового. Назву, код і опис редагує адміністратор.'
                        : 'Режим перегляду. Редагувати відомості підрозділу може лише адміністратор.'
                      : 'Локальний режим — відомості зберігаються на цьому пристрої.'}
                  </div>
                </div>
                {activeWorkspace && (
                  <span className="text-[10px] font-mono-tabular px-2 py-0.5 rounded bg-[#13191F] border border-[#2D3844] text-[#9AB0C4]">
                    ID: {activeWorkspace.id}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] text-[#A8B8C7] font-medium">
                    Назва підрозділу
                  </span>
                  <input
                    type="text"
                    value={editUnitName}
                    onChange={(e) => setEditUnitName(e.target.value)}
                    disabled={!canEditUnitDetails || isSavingProfile}
                    maxLength={100}
                    placeholder="Напр.: 31-ша окрема механізована бригада"
                    className="tactical-input rounded px-2.5 py-1.5 text-xs w-full disabled:opacity-55 disabled:cursor-not-allowed"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#A8B8C7] font-medium">
                    Код / позивний
                  </span>
                  <input
                    type="text"
                    value={editUnitCode}
                    onChange={(e) => setEditUnitCode(e.target.value.toUpperCase())}
                    disabled={!canEditUnitDetails || isSavingProfile}
                    maxLength={32}
                    placeholder="Напр.: 31-OMBR"
                    className="tactical-input rounded px-2.5 py-1.5 text-xs font-mono-tabular uppercase w-full disabled:opacity-55 disabled:cursor-not-allowed"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#A8B8C7] font-medium">
                  Опис / підпорядкування / примітки
                </span>
                <textarea
                  rows={3}
                  value={editUnitDesc}
                  onChange={(e) => setEditUnitDesc(e.target.value)}
                  disabled={!canEditUnitDetails || isSavingProfile}
                  maxLength={300}
                  placeholder="Напрямок роботи, контакти чергового пункту, примітки для зміни..."
                  className="tactical-input rounded px-2.5 py-1.5 text-xs w-full resize-none disabled:opacity-55 disabled:cursor-not-allowed"
                />
                <div className="text-[10px] text-[#75889A] text-right font-mono-tabular">
                  {editUnitDesc.length}/300
                </div>
              </label>

              <label className="block space-y-1 max-w-sm">
                <span className="text-[11px] text-[#A8B8C7] font-medium">
                  Черговий зміни
                </span>
                <input
                  type="text"
                  value={editDutyOfficer}
                  onChange={(e) => setEditDutyOfficer(e.target.value)}
                  disabled={!canEditDutyOfficer || isSavingProfile}
                  maxLength={80}
                  placeholder="Позивний або ПІБ чергового"
                  className="tactical-input rounded px-2.5 py-1.5 text-xs w-full disabled:opacity-55 disabled:cursor-not-allowed"
                />
              </label>

              {(canEditUnitDetails || canEditDutyOfficer) && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#2A3541]">
                  {isProfileDirty && (
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => {
                        setEditUnitName(unitProfile.name);
                        setEditUnitCode(unitProfile.code);
                        setEditUnitDesc(unitProfile.description);
                        setEditDutyOfficer(unitProfile.dutyOfficer);
                        setError(null);
                      }}
                      className="px-3 py-1.5 rounded bg-[#1C242B] hover:bg-[#27333E] border border-[#364452] text-[#B8C7D6] text-xs cursor-pointer"
                    >
                      Скасувати зміни
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isSavingProfile || !isProfileDirty}
                    className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingProfile ? 'Збереження…' : 'Зберегти відомості'}</span>
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Редагування бази даних (лише адмін) */}
          {user && tab === 'spaces' && activeWorkspace && isAdmin && (
            <section className="bg-[#182027] border border-[#2F3B47] rounded p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[11px] uppercase tracking-wider text-[#8EA2B4] font-semibold">
                  Редагування бази даних · Лише адміністратор
                </div>
                <div className="text-xs text-[#DCE6F0]">
                  Пряме редагування і видалення записів вильотів, журналу подій та довідників підрозділу у Firestore ({sorties.length} вильотів · {events.length} подій).
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setTab('database');
                    setError(null);
                    setNotice(null);
                  }}
                  className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Редагувати базу даних</span>
                </button>
              </div>
            </section>
          )}

          {/* TAB: SPACES */}
          {user && tab === 'spaces' && (
            <div className="space-y-4">
              {/* Pending incoming invites */}
              {incomingInvites.length > 0 && (
                <section className="bg-[#1D2A20] border border-[#496A4C] rounded p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-[#C8E7C3] font-semibold">
                    <Mail className="w-4 h-4 text-[#8BC27E]" />
                    <span>Вхідні запрошення ({incomingInvites.length})</span>
                  </div>
                  <div className="space-y-2">
                    {incomingInvites.map((inv) => (
                      <div
                        key={inv.id}
                        className="bg-[#161F18] border border-[#354E38] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-[#EAF2E8] font-semibold">{inv.workspaceName}</div>
                          <div className="text-[11px] text-[#9BB79E]">
                            {inv.workspaceCode} · Роль: {ROLE_LABELS[inv.role]} · Діє ще{' '}
                            {formatExpiry(inv.expiresAtMs)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyActionId === inv.id}
                          onClick={() => handleAccept(inv)}
                          className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {busyActionId === inv.id ? 'Підключення…' : 'Прийняти'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Active memberships */}
              <section className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8FA2B4]">
                  Доступні простори підрозділів
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {memberships.map((m) => {
                    const isCurrent = m.workspaceId === activeWorkspaceId;
                    return (
                      <button
                        key={m.workspaceId}
                        type="button"
                        onClick={() => {
                          onSelectWorkspace(m.workspaceId);
                          onClose();
                        }}
                        className={`text-left rounded p-3 border transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#243225] border-[#7C9A63] text-[#F0F6EC]'
                            : 'bg-[#1A222A] border-[#2F3B47] hover:border-[#4B5E70] text-[#D7E2EC]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm truncate">{m.workspaceName}</span>
                          {isCurrent && (
                            <span className="text-[11px] text-[#9FD37D] flex items-center gap-1 shrink-0">
                              <Check className="w-3.5 h-3.5" />
                              Активний
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#8FA3B5] mt-1 font-mono-tabular">
                          {m.workspaceCode} · {ROLE_LABELS[m.role]}
                        </div>
                      </button>
                    );
                  })}

                  {/* Autonomous local mode option */}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectWorkspace(null);
                      onClose();
                    }}
                    className={`text-left rounded p-3 border transition-colors cursor-pointer ${
                      activeWorkspaceId === null
                        ? 'bg-[#252E37] border-[#6C8296] text-[#EEF4FA]'
                        : 'bg-[#171E25] border-[#2A3540] hover:border-[#465768] text-[#B5C4D2]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm flex items-center gap-1.5">
                        <HardDrive className="w-3.5 h-3.5 text-[#8DA0B2]" />
                        Локальний режим (цей ПК)
                      </span>
                      {activeWorkspaceId === null && (
                        <span className="text-[11px] text-[#9AC1E0] flex items-center gap-1 shrink-0">
                          <Check className="w-3.5 h-3.5" />
                          Активний
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#8396A8] mt-1">
                      Без синхронізації з хмарною базою Firestore
                    </div>
                  </button>
                </div>
              </section>

              {/* Create & Join side-by-side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <form
                  onSubmit={handleCreate}
                  className="bg-[#182027] border border-[#2F3B47] rounded p-3.5 space-y-2.5"
                >
                  <div className="font-semibold text-[#E6EFE4] flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-[#90B77D]" />
                    <span>Створити новий підрозділ</span>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[#8DA0B2] block">Назва підрозділу / групи</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={100}
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Напр.: 1-й КЦ сектор Схід"
                      className="tactical-input w-full rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[#8DA0B2] block">Короткий код / позивний</label>
                    <input
                      type="text"
                      required
                      minLength={1}
                      maxLength={32}
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                      placeholder="Напр.: KC-SKHID"
                      className="tactical-input w-full rounded px-2.5 py-1.5 text-xs font-mono-tabular uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[#8DA0B2] block">Опис (необов’язково)</label>
                    <input
                      type="text"
                      maxLength={300}
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      placeholder="Призначення або зона відповідальності"
                      className="tactical-input w-full rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isCreating || newName.trim().length < 2 || !newCode.trim()}
                    className="tactical-btn-olive w-full py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isCreating ? 'Створення простору…' : 'Створити окрему базу'}
                  </button>
                </form>

                <form
                  onSubmit={handleRedeem}
                  className="bg-[#182027] border border-[#2F3B47] rounded p-3.5 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-2.5">
                    <div className="font-semibold text-[#E6EFE4] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#8BB3D6]" />
                      <span>Приєднатися за кодом запрошення</span>
                    </div>
                    <p className="text-[11px] text-[#8FA2B4] leading-relaxed">
                      Отримайте код від адміністратора підрозділу. Ваша роль (оператор, спостерігач
                      або адміністратор) визначається самим кодом на рівні правил безпеки сервера.
                    </p>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#8DA0B2] block">Код запрошення</label>
                      <input
                        type="text"
                        required
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="KCS-7K4M-9P2X"
                        className="tactical-input w-full rounded px-2.5 py-2 text-sm font-mono-tabular tracking-widest uppercase"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isJoining || joinCode.trim().length < 6}
                    className="w-full py-1.5 rounded bg-[#263544] hover:bg-[#314559] border border-[#44617C] text-[#E2EEF9] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isJoining ? 'Перевірка коду…' : 'Приєднатися до підрозділу'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB: MEMBERS */}
          {user && tab === 'members' && activeWorkspace && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-[#8FA2B4]">
                  Учасники простору <strong className="text-[#E6EFE4]">{activeWorkspace.name}</strong>{' '}
                  ({members.length})
                </div>
                <div className="text-[11px] text-[#7F93A6] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#8CA97B]" />
                  <span>Ваша роль: {activeRole ? ROLE_LABELS[activeRole] : '—'}</span>
                </div>
              </div>

              <div className="border border-[#2E3A46] rounded overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#182027] text-[11px] text-[#8DA0B2] border-b border-[#2E3A46]">
                      <th className="px-3 py-2 font-medium">Користувач</th>
                      <th className="px-3 py-2 font-medium">Роль</th>
                      <th className="px-3 py-2 font-medium text-right">Дії</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#26303A]">
                    {members.map((m) => {
                      const isSelf = m.uid === user.uid;
                      return (
                        <tr key={m.uid} className="bg-[#1B232B]/70 hover:bg-[#202A34]">
                          <td className="px-3 py-2">
                            <div className="font-medium text-[#E8EFE4]">
                              {m.displayName}
                              {isSelf && <span className="text-[#88B86A] ml-1.5">(ви)</span>}
                            </div>
                            <div className="text-[11px] text-[#8498AA]">{m.email}</div>
                          </td>
                          <td className="px-3 py-2">
                            {isAdmin ? (
                              <select
                                value={m.role}
                                disabled={busyActionId === m.uid}
                                onChange={(e) =>
                                  handleRoleChange(m, e.target.value as WorkspaceRole)
                                }
                                className="tactical-input rounded px-2 py-1 text-xs cursor-pointer"
                              >
                                <option value="admin">Адміністратор</option>
                                <option value="operator">Оператор</option>
                                <option value="viewer">Спостерігач</option>
                              </select>
                            ) : (
                              <span className="text-[#CFDCE7]">{ROLE_LABELS[m.role]}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {(isAdmin || isSelf) && (
                              <button
                                type="button"
                                disabled={
                                  busyActionId === m.uid ||
                                  (m.role === 'admin' && adminCount <= 1)
                                }
                                onClick={() => handleRemoveMember(m)}
                                title={
                                  m.role === 'admin' && adminCount <= 1
                                    ? 'Останній адміністратор'
                                    : isSelf
                                    ? 'Вийти з підрозділу'
                                    : 'Відкликати доступ'
                                }
                                className="px-2 py-1 rounded bg-[#2C1F21] hover:bg-[#41282B] border border-[#61393C] text-[#EEA8A8] text-[11px] cursor-pointer disabled:opacity-35"
                              >
                                {isSelf ? 'Покинути' : 'Видалити'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="text-[11px] text-[#7E92A4] space-y-0.5 pt-1">
                {(['admin', 'operator', 'viewer'] as WorkspaceRole[]).map((r) => (
                  <div key={r}>
                    <strong className="text-[#B8C7D4]">{ROLE_LABELS[r]}</strong>: {ROLE_HINTS[r]}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: INVITES (ADMIN ONLY) */}
          {user && tab === 'invites' && isAdmin && activeWorkspace && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Email Invites */}
              <div className="bg-[#182027] border border-[#2F3B47] rounded p-3.5 space-y-3">
                <div className="font-semibold text-[#E8EFE4] flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-[#90B77D]" />
                  <span>Запрошення за email</span>
                </div>
                <form onSubmit={handleSendEmailInvite} className="space-y-2">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="operator@gmail.com"
                    className="tactical-input w-full rounded px-2.5 py-1.5 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={inviteEmailRole}
                      onChange={(e) => setInviteEmailRole(e.target.value as WorkspaceRole)}
                      className="tactical-input rounded px-2 py-1.5 text-xs"
                    >
                      <option value="operator">Оператор</option>
                      <option value="viewer">Спостерігач</option>
                      <option value="admin">Адміністратор</option>
                    </select>
                    <select
                      value={inviteEmailDays}
                      onChange={(e) => setInviteEmailDays(Number(e.target.value))}
                      className="tactical-input rounded px-2 py-1.5 text-xs"
                    >
                      <option value={1}>Діє 1 день</option>
                      <option value={7}>Діє 7 днів</option>
                      <option value={30}>Діє 30 днів</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={isSendingInvite || !inviteEmail.trim()}
                    className="tactical-btn-olive w-full py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isSendingInvite ? 'Збереження…' : 'Додати запрошення'}
                  </button>
                </form>

                <div className="space-y-1.5 pt-1 border-t border-[#2A3540]">
                  <div className="text-[11px] text-[#8DA0B2]">
                    Очікують прийняття ({emailInvites.length})
                  </div>
                  {emailInvites.length === 0 ? (
                    <div className="text-[11px] text-[#6B7E90] py-2">
                      Немає активних email-запрошень.
                    </div>
                  ) : (
                    emailInvites.map((inv) => (
                      <div
                        key={inv.id}
                        className="bg-[#141B21] border border-[#2A3540] rounded px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[#E0EAF2] truncate">{inv.email}</div>
                          <div className="text-[10px] text-[#8599AB]">
                            {ROLE_LABELS[inv.role]} · {formatExpiry(inv.expiresAtMs)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            revokeEmailInvite(inv.id).catch((err) =>
                              setError(formatFirestoreErrorForUser(err))
                            )
                          }
                          title="Скасувати запрошення"
                          className="p-1 rounded hover:bg-[#3A2225] text-[#A2B1C0] hover:text-[#F09A9A] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Join Codes */}
              <div className="bg-[#182027] border border-[#2F3B47] rounded p-3.5 space-y-3">
                <div className="font-semibold text-[#E8EFE4] flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#8BB3D6]" />
                  <span>Коди запрошення</span>
                </div>
                <form onSubmit={handleGenerateCode} className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={codeRole}
                      onChange={(e) => setCodeRole(e.target.value as WorkspaceRole)}
                      className="tactical-input rounded px-2 py-1.5 text-xs"
                    >
                      <option value="operator">Оператор</option>
                      <option value="viewer">Спостерігач</option>
                      <option value="admin">Адмін</option>
                    </select>
                    <select
                      value={codeMaxUses}
                      onChange={(e) => setCodeMaxUses(Number(e.target.value))}
                      className="tactical-input rounded px-2 py-1.5 text-xs"
                    >
                      <option value={1}>1 вхід</option>
                      <option value={5}>5 входів</option>
                      <option value={10}>10 входів</option>
                      <option value={25}>25 входів</option>
                    </select>
                    <select
                      value={codeHours}
                      onChange={(e) => setCodeHours(Number(e.target.value))}
                      className="tactical-input rounded px-2 py-1.5 text-xs"
                    >
                      <option value={24}>24 год</option>
                      <option value={72}>3 дні</option>
                      <option value={168}>7 днів</option>
                      <option value={720}>30 днів</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={isGeneratingCode}
                    className="w-full py-1.5 rounded bg-[#263544] hover:bg-[#314559] border border-[#44617C] text-[#E2EEF9] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isGeneratingCode ? 'Генерація…' : 'Згенерувати новий код'}
                  </button>
                </form>

                <div className="space-y-1.5 pt-1 border-t border-[#2A3540]">
                  <div className="text-[11px] text-[#8DA0B2]">
                    Створені коди ({inviteCodes.length})
                  </div>
                  {inviteCodes.length === 0 ? (
                    <div className="text-[11px] text-[#6B7E90] py-2">
                      Кодів запрошення ще не створено.
                    </div>
                  ) : (
                    inviteCodes.map((c) => {
                      const expired = c.expiresAtMs <= Date.now();
                      const exhausted = c.usedCount >= c.maxUses;
                      return (
                        <div
                          key={c.code}
                          className="bg-[#141B21] border border-[#2A3540] rounded px-2.5 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div
                              className={`font-mono-tabular font-semibold tracking-wider ${
                                c.active && !expired && !exhausted
                                  ? 'text-[#E6EFE4]'
                                  : 'text-[#6F8294] line-through'
                              }`}
                            >
                              {c.code}
                            </div>
                            <div className="text-[10px] text-[#8599AB] font-mono-tabular">
                              {ROLE_LABELS[c.role]} · {c.usedCount}/{c.maxUses} ·{' '}
                              {formatExpiry(c.expiresAtMs)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyCode(c.code)}
                              title="Скопіювати код"
                              className="p-1 rounded hover:bg-[#24303B] text-[#A2B1C0] hover:text-[#E6EFE4] cursor-pointer"
                            >
                              {copiedCode === c.code ? (
                                <Check className="w-3.5 h-3.5 text-[#88D18E]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                toggleInviteCode(c.code, !c.active).catch((err) =>
                                  setError(formatFirestoreErrorForUser(err))
                                )
                              }
                              title={c.active ? 'Призупинити код' : 'Активувати код'}
                              className="p-1 rounded hover:bg-[#24303B] text-[#A2B1C0] hover:text-[#E6EFE4] cursor-pointer"
                            >
                              {c.active ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                deleteInviteCode(c.code).catch((err) =>
                                  setError(formatFirestoreErrorForUser(err))
                                )
                              }
                              title="Видалити код"
                              className="p-1 rounded hover:bg-[#3A2225] text-[#A2B1C0] hover:text-[#F09A9A] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: DATABASE EDITOR (ADMIN ONLY) */}
          {user && tab === 'database' && isAdmin && activeWorkspace && (
            <AdminDatabaseEditor
              workspaceName={activeWorkspace.name}
              sorties={sorties}
              events={events}
              brigades={brigades}
              crews={crews}
              munitions={munitions}
              initialEditSortieId={initialEditSortieId}
              onClearInitialEditSortie={onClearInitialEditSortie}
              onUpdateSortie={onAdminUpdateSortie}
              onDeleteSortie={onAdminDeleteSortie}
              onUpdateEvent={onAdminUpdateEvent}
              onDeleteEvent={onAdminDeleteEvent}
              onClearEvents={onAdminClearEvents}
              onUpdateDictionaries={onAdminUpdateDictionaries}
              onError={setError}
              onNotice={setNotice}
            />
          )}
        </div>
      </div>
    </div>
  );
};
