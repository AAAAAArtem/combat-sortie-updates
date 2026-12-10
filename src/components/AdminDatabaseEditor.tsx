import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Database,
  ListChecks,
  Pencil,
  Plus,
  Radio,
  Save,
  Search,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { EventLogEntry, SortieOutcome, SortieRecord, SortieSource } from '../types';
import { formatFirestoreErrorForUser } from '../services/firestoreService';

interface AdminDatabaseEditorProps {
  workspaceName: string;
  sorties: SortieRecord[];
  events: EventLogEntry[];
  brigades: string[];
  crews: string[];
  munitions: string[];
  initialEditSortieId?: string | null;
  onClearInitialEditSortie?: () => void;
  onUpdateSortie: (record: SortieRecord) => Promise<void>;
  onDeleteSortie: (sortieId: string) => Promise<void>;
  onUpdateEvent: (entry: EventLogEntry) => Promise<void>;
  onDeleteEvent: (eventId: string) => Promise<void>;
  onClearEvents: () => Promise<void>;
  onUpdateDictionaries: (patch: {
    brigades?: string[];
    crews?: string[];
    munitions?: string[];
  }) => Promise<void>;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}

type DbSection = 'sorties' | 'events' | 'dictionaries';
type DictKey = 'brigades' | 'munitions' | 'crews';

const OUTCOMES: SortieOutcome[] = [
  'Ціль уражено',
  'Виліт триває',
  'Повернення БпЛА',
  'Втрата борту',
  'Зрив завдання',
];

const SOURCES: SortieSource[] = ['Ручний ввід', 'Excel імпорт', 'Google Таблиця'];

const EVENT_CATEGORIES: EventLogEntry['category'][] = [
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
];

const SEVERITIES: Array<{ value: EventLogEntry['severity']; label: string }> = [
  { value: 'normal', label: 'Звичайна' },
  { value: 'success', label: 'Успішно' },
  { value: 'warning', label: 'Попередження' },
  { value: 'alert', label: 'Тривога' },
];

export const AdminDatabaseEditor: React.FC<AdminDatabaseEditorProps> = ({
  workspaceName,
  sorties,
  events,
  brigades,
  crews,
  munitions,
  initialEditSortieId,
  onClearInitialEditSortie,
  onUpdateSortie,
  onDeleteSortie,
  onUpdateEvent,
  onDeleteEvent,
  onClearEvents,
  onUpdateDictionaries,
  onError,
  onNotice,
}) => {
  const [section, setSection] = useState<DbSection>('sorties');

  // Sorties editor state
  const [sortieSearch, setSortieSearch] = useState('');
  const [missionFilter, setMissionFilter] = useState('all');
  const [editingSortie, setEditingSortie] = useState<SortieRecord | null>(null);
  const [pendingDeleteSortieId, setPendingDeleteSortieId] = useState<string | null>(null);
  const [isSavingSortie, setIsSavingSortie] = useState(false);

  // Events editor state
  const [eventSearch, setEventSearch] = useState('');
  const [editingEvent, setEditingEvent] = useState<EventLogEntry | null>(null);
  const [pendingDeleteEventId, setPendingDeleteEventId] = useState<string | null>(null);
  const [confirmClearAllEvents, setConfirmClearAllEvents] = useState(false);
  const [isSavingEvent, setIsSavingEvent] = useState(false);

  // Dictionaries editor state
  const [dictKey, setDictKey] = useState<DictKey>('brigades');
  const [newDictValue, setNewDictValue] = useState('');
  const [editingDictIdx, setEditingDictIdx] = useState<number | null>(null);
  const [editingDictText, setEditingDictText] = useState('');
  const [isSavingDict, setIsSavingDict] = useState(false);

  useEffect(() => {
    if (!initialEditSortieId) return;
    const match = sorties.find((s) => s.id === initialEditSortieId);
    if (match) {
      setSection('sorties');
      setEditingSortie({ ...match });
      setPendingDeleteSortieId(null);
    }
    onClearInitialEditSortie?.();
  }, [initialEditSortieId, sorties, onClearInitialEditSortie]);

  const distinctMissions = useMemo(() => {
    const map = new Map<string, string>();
    sorties.forEach((s) => {
      const mId = (s.missionId || '').trim();
      if (!mId) return;
      if (!map.has(mId)) {
        map.set(mId, (s.missionName || '').trim());
      }
    });
    return Array.from(map.entries());
  }, [sorties]);

  const filteredSorties = useMemo(() => {
    const q = sortieSearch.trim().toLowerCase();
    return sorties.filter((s) => {
      if (missionFilter !== 'all' && (s.missionId || '').trim() !== missionFilter) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        (s.missionId || '').toLowerCase().includes(q) ||
        (s.missionName || '').toLowerCase().includes(q) ||
        (s.sector || '').toLowerCase().includes(q) ||
        s.brigade.toLowerCase().includes(q) ||
        s.crew.toLowerCase().includes(q) ||
        s.munition.toLowerCase().includes(q) ||
        s.notes.toLowerCase().includes(q)
      );
    });
  }, [sorties, missionFilter, sortieSearch]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (ev) =>
        ev.id.toLowerCase().includes(q) ||
        ev.title.toLowerCase().includes(q) ||
        ev.details.toLowerCase().includes(q) ||
        ev.category.toLowerCase().includes(q) ||
        (ev.missionId || '').toLowerCase().includes(q) ||
        (ev.brigade || '').toLowerCase().includes(q) ||
        (ev.munition || '').toLowerCase().includes(q)
    );
  }, [events, eventSearch]);

  const activeDictItems =
    dictKey === 'brigades' ? brigades : dictKey === 'munitions' ? munitions : crews;

  const handleSaveSortie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSortie) return;
    onError(null);
    onNotice(null);

    const dispatched = Math.max(0, Math.round(Number(editingSortie.dispatchedSorties) || 0));
    const hits = Math.max(0, Math.round(Number(editingSortie.completedHits) || 0));
    const missed = Math.max(0, Math.round(Number(editingSortie.missedHits) || 0));

    const updated: SortieRecord = {
      ...editingSortie,
      missionId: (editingSortie.missionId || '').trim(),
      missionName: (editingSortie.missionName || '').trim(),
      sector: (editingSortie.sector || '').trim(),
      inSector: (editingSortie.inSector || '').trim(),
      brigade: editingSortie.brigade.trim(),
      crew: editingSortie.crew.trim(),
      munition: editingSortie.munition.trim(),
      dispatchedSorties: dispatched,
      dispatchedAmmo: dispatched,
      completedHits: hits,
      completedSorties: hits,
      missedHits: missed,
      notes: editingSortie.notes.trim(),
    };

    setIsSavingSortie(true);
    try {
      await onUpdateSortie(updated);
      setEditingSortie(null);
      onNotice(`Запис вильоту ${updated.id} оновлено в базі даних.`);
    } catch (err) {
      onError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingSortie(false);
    }
  };

  const handleConfirmDeleteSortie = async (id: string) => {
    onError(null);
    onNotice(null);
    setIsSavingSortie(true);
    try {
      await onDeleteSortie(id);
      if (editingSortie?.id === id) setEditingSortie(null);
      setPendingDeleteSortieId(null);
      onNotice(`Запис вильоту ${id} видалено з бази даних.`);
    } catch (err) {
      onError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingSortie(false);
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    onError(null);
    onNotice(null);
    if (!editingEvent.title.trim()) {
      onError('Заголовок події не може бути порожнім.');
      return;
    }
    setIsSavingEvent(true);
    try {
      await onUpdateEvent({
        ...editingEvent,
        title: editingEvent.title.trim(),
        details: editingEvent.details.trim(),
        missionId: (editingEvent.missionId || '').trim(),
        missionName: (editingEvent.missionName || '').trim(),
        coordinates: (editingEvent.coordinates || '').trim(),
        brigade: (editingEvent.brigade || '').trim(),
        crew: (editingEvent.crew || '').trim(),
        munition: (editingEvent.munition || '').trim(),
      });
      setEditingEvent(null);
      onNotice(`Подію ${editingEvent.id} оновлено в базі даних.`);
    } catch (err) {
      onError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingEvent(false);
    }
  };

  const handleConfirmDeleteEvent = async (id: string) => {
    onError(null);
    onNotice(null);
    setIsSavingEvent(true);
    try {
      await onDeleteEvent(id);
      if (editingEvent?.id === id) setEditingEvent(null);
      setPendingDeleteEventId(null);
      onNotice(`Подію ${id} видалено з бази даних.`);
    } catch (err) {
      onError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingEvent(false);
    }
  };

  const handleConfirmClearAllEvents = async () => {
    onError(null);
    onNotice(null);
    setIsSavingEvent(true);
    try {
      await onClearEvents();
      setConfirmClearAllEvents(false);
      setEditingEvent(null);
      onNotice('Усі події журналу очищено з бази даних.');
    } catch (err) {
      onError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingEvent(false);
    }
  };

  const commitDictionaryList = async (key: DictKey, nextList: string[], successMsg: string) => {
    onError(null);
    onNotice(null);
    setIsSavingDict(true);
    try {
      await onUpdateDictionaries({ [key]: nextList });
      onNotice(successMsg);
    } catch (err) {
      onError(formatFirestoreErrorForUser(err));
    } finally {
      setIsSavingDict(false);
    }
  };

  const handleAddDictItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newDictValue.trim();
    if (!cleaned) return;
    if (activeDictItems.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      onError(`Елемент «${cleaned}» уже є у довіднику.`);
      return;
    }
    await commitDictionaryList(
      dictKey,
      [...activeDictItems, cleaned],
      `Додано «${cleaned}» до довідника.`
    );
    setNewDictValue('');
  };

  const handleSaveDictRename = async (idx: number) => {
    const cleaned = editingDictText.trim();
    if (!cleaned) return;
    const nextList = activeDictItems.map((item, i) => (i === idx ? cleaned : item));
    await commitDictionaryList(dictKey, nextList, `Запис довідника оновлено на «${cleaned}».`);
    setEditingDictIdx(null);
    setEditingDictText('');
  };

  const handleRemoveDictItem = async (idx: number) => {
    const removed = activeDictItems[idx];
    const nextList = activeDictItems.filter((_, i) => i !== idx);
    await commitDictionaryList(dictKey, nextList, `Видалено «${removed}» з довідника.`);
  };

  return (
    <div className="space-y-3">
      {/* Header Banner */}
      <div className="bg-[#182027] border border-[#354656] rounded p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="w-4 h-4 text-[#9FD37D] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#E8EFE4] truncate">
              Пряме редагування бази даних підрозділу «{workspaceName}»
            </div>
            <div className="text-[11px] text-[#8DA0B2]">
              Доступно лише адміністратору · Усі зміни миттєво синхронізуються у Firestore
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSection('sorties')}
            className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
              section === 'sorties'
                ? 'bg-[#2C3A2C] border-[#6F8F5A] text-[#ECF4E6]'
                : 'bg-[#1D262F] border-[#32404E] text-[#A9BAC9] hover:text-[#E2ECF4]'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Вильоти ({sorties.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('events')}
            className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
              section === 'events'
                ? 'bg-[#2C3A2C] border-[#6F8F5A] text-[#ECF4E6]'
                : 'bg-[#1D262F] border-[#32404E] text-[#A9BAC9] hover:text-[#E2ECF4]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Події ({events.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('dictionaries')}
            className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
              section === 'dictionaries'
                ? 'bg-[#2C3A2C] border-[#6F8F5A] text-[#ECF4E6]'
                : 'bg-[#1D262F] border-[#32404E] text-[#A9BAC9] hover:text-[#E2ECF4]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Довідники</span>
          </button>
        </div>
      </div>

      {/* SECTION: SORTIES */}
      {section === 'sorties' && (
        <div className="space-y-3">
          {editingSortie && (
            <form
              onSubmit={handleSaveSortie}
              className="bg-[#1A2420] border border-[#5B784E] rounded p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#2F4032] pb-2">
                <div className="font-semibold text-[#EAF3E4] flex items-center gap-2">
                  <Pencil className="w-3.5 h-3.5 text-[#9FD37D]" />
                  <span>
                    Редагування запису <span className="font-mono-tabular">{editingSortie.id}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSortie(null)}
                  className="p-1 rounded hover:bg-[#2A382E] text-[#A9BAC9] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">ID місії</span>
                  <input
                    type="text"
                    maxLength={64}
                    value={editingSortie.missionId || ''}
                    onChange={(e) =>
                      setEditingSortie({ ...editingSortie, missionId: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Назва місії</span>
                  <input
                    type="text"
                    maxLength={140}
                    value={editingSortie.missionName || ''}
                    onChange={(e) =>
                      setEditingSortie({ ...editingSortie, missionName: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Координати MGRS</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={editingSortie.sector || ''}
                    onChange={(e) => setEditingSortie({ ...editingSortie, sector: e.target.value })}
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">В смузі</span>
                  <input
                    type="text"
                    maxLength={100}
                    value={editingSortie.inSector || ''}
                    onChange={(e) =>
                      setEditingSortie({ ...editingSortie, inSector: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Бригада</span>
                  <input
                    type="text"
                    maxLength={100}
                    list="admin-db-brigades"
                    value={editingSortie.brigade}
                    onChange={(e) =>
                      setEditingSortie({ ...editingSortie, brigade: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Екіпаж / Розрахунок</span>
                  <input
                    type="text"
                    maxLength={100}
                    list="admin-db-crews"
                    value={editingSortie.crew}
                    onChange={(e) => setEditingSortie({ ...editingSortie, crew: e.target.value })}
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Засіб ураження</span>
                  <input
                    type="text"
                    maxLength={100}
                    list="admin-db-munitions"
                    value={editingSortie.munition}
                    onChange={(e) =>
                      setEditingSortie({ ...editingSortie, munition: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Результат</span>
                  <select
                    value={editingSortie.outcome}
                    onChange={(e) =>
                      setEditingSortie({
                        ...editingSortie,
                        outcome: e.target.value as SortieOutcome,
                      })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs cursor-pointer"
                  >
                    {OUTCOMES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Відправлено</span>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    value={editingSortie.dispatchedSorties}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setEditingSortie({
                        ...editingSortie,
                        dispatchedSorties: val,
                        dispatchedAmmo: val,
                      });
                    }}
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Влучань</span>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    value={editingSortie.completedHits}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setEditingSortie({
                        ...editingSortie,
                        completedHits: val,
                        completedSorties: val,
                      });
                    }}
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Не влучань</span>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    value={editingSortie.missedHits || 0}
                    onChange={(e) =>
                      setEditingSortie({
                        ...editingSortie,
                        missedHits: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Джерело</span>
                  <select
                    value={editingSortie.source}
                    onChange={(e) =>
                      setEditingSortie({
                        ...editingSortie,
                        source: e.target.value as SortieSource,
                      })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs cursor-pointer"
                  >
                    {SOURCES.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[11px] text-[#9EB2C4]">Примітки (до 600 символів)</span>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={editingSortie.notes}
                  onChange={(e) => setEditingSortie({ ...editingSortie, notes: e.target.value })}
                  className="tactical-input w-full rounded px-2 py-1.5 text-xs resize-none"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-[#C4D3E0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingSortie.syncedToSheets)}
                    onChange={(e) =>
                      setEditingSortie({ ...editingSortie, syncedToSheets: e.target.checked })
                    }
                    className="rounded border-[#465768]"
                  />
                  <span>Позначено як передано в Google Таблицю</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingSortie}
                    onClick={() => setEditingSortie(null)}
                    className="px-3 py-1.5 rounded bg-[#222B34] hover:bg-[#2E3A46] border border-[#3B4A59] text-xs text-[#C6D4E0] cursor-pointer"
                  >
                    Скасувати
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingSortie}
                    className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingSortie ? 'Збереження…' : 'Зберегти зміни в БД'}</span>
                  </button>
                </div>
              </div>

              <datalist id="admin-db-brigades">
                {brigades.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
              <datalist id="admin-db-crews">
                {crews.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <datalist id="admin-db-munitions">
                {munitions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </form>
          )}

          {/* Filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-[#7F8E9E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sortieSearch}
                  onChange={(e) => setSortieSearch(e.target.value)}
                  placeholder="Пошук по ID, місії, бригаді, БК..."
                  className="tactical-input rounded pl-8 pr-2.5 py-1.5 text-xs w-full"
                />
              </div>
              <select
                value={missionFilter}
                onChange={(e) => setMissionFilter(e.target.value)}
                className="tactical-input rounded px-2.5 py-1.5 text-xs cursor-pointer max-w-[220px]"
              >
                <option value="all">Усі місії ({sorties.length})</option>
                {distinctMissions.map(([mId, mName]) => (
                  <option key={mId} value={mId}>
                    {mId}
                    {mName ? ` · ${mName}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-[#8DA0B2]">
              Показано {filteredSorties.length} із {sorties.length}
            </div>
          </div>

          {/* Sorties list */}
          <div className="border border-[#2E3A46] rounded overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[#182027] text-[11px] text-[#8DA0B2] border-b border-[#2E3A46]">
                <tr>
                  <th className="px-2.5 py-2 font-medium whitespace-nowrap">ID / Час</th>
                  <th className="px-2.5 py-2 font-medium whitespace-nowrap">Місія / MGRS</th>
                  <th className="px-2.5 py-2 font-medium whitespace-nowrap">Бригада / Засіб</th>
                  <th className="px-2.5 py-2 font-medium text-right whitespace-nowrap">
                    Відп / Вл / НВ
                  </th>
                  <th className="px-2.5 py-2 font-medium text-right whitespace-nowrap">Дії</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#26303A]">
                {filteredSorties.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#7E92A4]">
                      Записів вильотів за поточним фільтром не знайдено.
                    </td>
                  </tr>
                ) : (
                  filteredSorties.map((s) => (
                    <tr
                      key={s.id}
                      className={`hover:bg-[#202A34] ${
                        editingSortie?.id === s.id ? 'bg-[#223026]' : 'bg-[#171E25]/80'
                      }`}
                    >
                      <td className="px-2.5 py-2 whitespace-nowrap">
                        <div className="font-mono-tabular text-[#D6E3EE]">{s.id}</div>
                        <div className="text-[10px] font-mono-tabular text-[#8498AA]">
                          {s.entryTimeFormatted || s.sortieTime}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 max-w-[200px]">
                        <div className="font-mono-tabular text-[#A9DF8A] truncate">
                          {s.missionId || '—'} {s.missionName ? `· ${s.missionName}` : ''}
                        </div>
                        <div className="text-[10px] font-mono-tabular text-[#9ABBD0] truncate">
                          {s.sector || '—'}
                          {s.inSector ? ` (${s.inSector})` : ''}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 max-w-[200px]">
                        <div className="text-[#E6EFE4] font-medium truncate">
                          {s.brigade || '—'}
                        </div>
                        <div className="text-[10px] text-[#97ABBD] truncate">
                          {s.munition || '—'}
                          {s.crew ? ` · ${s.crew}` : ''}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono-tabular whitespace-nowrap">
                        <span className="text-[#D2DFEC]">{s.dispatchedSorties}</span>
                        {' / '}
                        <span className="text-[#84D68E] font-semibold">{s.completedHits}</span>
                        {' / '}
                        <span className="text-[#E2B46D]">{s.missedHits || 0}</span>
                      </td>
                      <td className="px-2.5 py-2 text-right whitespace-nowrap">
                        {pendingDeleteSortieId === s.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isSavingSortie}
                              onClick={() => handleConfirmDeleteSortie(s.id)}
                              className="px-2 py-1 rounded bg-[#7E2D2D] hover:bg-[#973737] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                            >
                              Підтвердити
                            </button>
                            <button
                              type="button"
                              disabled={isSavingSortie}
                              onClick={() => setPendingDeleteSortieId(null)}
                              className="px-2 py-1 rounded bg-[#27313B] text-[#C8D4E0] text-[11px] cursor-pointer"
                            >
                              Ні
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSortie({ ...s });
                                setPendingDeleteSortieId(null);
                              }}
                              title="Редагувати запис у БД"
                              className="p-1.5 rounded bg-[#212C36] hover:bg-[#2C3B48] text-[#B7CCE0] hover:text-[#FFFFFF] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteSortieId(s.id)}
                              title="Видалити запис із БД"
                              className="p-1.5 rounded bg-[#2A1D20] hover:bg-[#41262A] text-[#D89393] hover:text-[#FFACAC] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION: EVENTS */}
      {section === 'events' && (
        <div className="space-y-3">
          {editingEvent && (
            <form
              onSubmit={handleSaveEvent}
              className="bg-[#1A2420] border border-[#5B784E] rounded p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#2F4032] pb-2">
                <div className="font-semibold text-[#EAF3E4] flex items-center gap-2">
                  <Pencil className="w-3.5 h-3.5 text-[#9FD37D]" />
                  <span>
                    Редагування події <span className="font-mono-tabular">{editingEvent.id}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingEvent(null)}
                  className="p-1 rounded hover:bg-[#2A382E] text-[#A9BAC9] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="sm:col-span-2 space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Заголовок</span>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={editingEvent.title}
                    onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })}
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Категорія</span>
                  <select
                    value={editingEvent.category}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        category: e.target.value as EventLogEntry['category'],
                      })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs cursor-pointer"
                  >
                    {EVENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">ID місії</span>
                  <input
                    type="text"
                    maxLength={64}
                    value={editingEvent.missionId || ''}
                    onChange={(e) =>
                      setEditingEvent({ ...editingEvent, missionId: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Координати</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={editingEvent.coordinates || ''}
                    onChange={(e) =>
                      setEditingEvent({ ...editingEvent, coordinates: e.target.value })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs font-mono-tabular"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-[#9EB2C4]">Важливість</span>
                  <select
                    value={editingEvent.severity}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        severity: e.target.value as EventLogEntry['severity'],
                      })
                    }
                    className="tactical-input w-full rounded px-2 py-1.5 text-xs cursor-pointer"
                  >
                    {SEVERITIES.map((sv) => (
                      <option key={sv.value} value={sv.value}>
                        {sv.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[11px] text-[#9EB2C4]">Деталі події</span>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={editingEvent.details}
                  onChange={(e) => setEditingEvent({ ...editingEvent, details: e.target.value })}
                  className="tactical-input w-full rounded px-2 py-1.5 text-xs resize-none"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingEvent}
                  onClick={() => setEditingEvent(null)}
                  className="px-3 py-1.5 rounded bg-[#222B34] hover:bg-[#2E3A46] border border-[#3B4A59] text-xs text-[#C6D4E0] cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  disabled={isSavingEvent}
                  className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingEvent ? 'Збереження…' : 'Зберегти подію'}</span>
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#7F8E9E] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={eventSearch}
                onChange={(e) => setEventSearch(e.target.value)}
                placeholder="Пошук по заголовку, деталях, місії..."
                className="tactical-input rounded pl-8 pr-2.5 py-1.5 text-xs w-full"
              />
            </div>

            {events.length > 0 &&
              (confirmClearAllEvents ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSavingEvent}
                    onClick={handleConfirmClearAllEvents}
                    className="px-2.5 py-1.5 rounded bg-[#7E2D2D] hover:bg-[#973737] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Очистити всі ({events.length})
                  </button>
                  <button
                    type="button"
                    disabled={isSavingEvent}
                    onClick={() => setConfirmClearAllEvents(false)}
                    className="px-2 py-1.5 rounded bg-[#27313B] text-[#C8D4E0] text-xs cursor-pointer"
                  >
                    Ні
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAllEvents(true)}
                  className="px-2.5 py-1.5 rounded bg-[#2C1F21] hover:bg-[#41282B] border border-[#61393C] text-[#EEA8A8] text-xs cursor-pointer"
                >
                  Очистити журнал подій
                </button>
              ))}
          </div>

          <div className="border border-[#2E3A46] rounded divide-y divide-[#26303A] max-h-[340px] overflow-y-auto">
            {filteredEvents.length === 0 ? (
              <div className="py-6 text-center text-[#7E92A4]">Подій не знайдено.</div>
            ) : (
              filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`px-3 py-2 flex items-start justify-between gap-2 ${
                    editingEvent?.id === ev.id ? 'bg-[#223026]' : 'bg-[#171E25]/80 hover:bg-[#1E2730]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono-tabular text-[#89A0B4]">
                        {ev.dateFormatted} {ev.timeFormatted}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#212B35] text-[#B7C9D9] font-medium">
                        {ev.category}
                      </span>
                      {ev.missionId && (
                        <span className="font-mono-tabular text-[#A9DF8A]">{ev.missionId}</span>
                      )}
                    </div>
                    <div className="text-xs font-medium text-[#E8EFE4] mt-0.5">{ev.title}</div>
                    {ev.details && (
                      <div className="text-[11px] text-[#97ABBD] mt-0.5 break-words">
                        {ev.details}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0">
                    {pendingDeleteEventId === ev.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isSavingEvent}
                          onClick={() => handleConfirmDeleteEvent(ev.id)}
                          className="px-2 py-1 rounded bg-[#7E2D2D] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Так
                        </button>
                        <button
                          type="button"
                          disabled={isSavingEvent}
                          onClick={() => setPendingDeleteEventId(null)}
                          className="px-2 py-1 rounded bg-[#27313B] text-[#C8D4E0] text-[11px] cursor-pointer"
                        >
                          Ні
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEvent({ ...ev });
                            setPendingDeleteEventId(null);
                          }}
                          title="Редагувати подію"
                          className="p-1.5 rounded bg-[#212C36] hover:bg-[#2C3B48] text-[#B7CCE0] hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteEventId(ev.id)}
                          title="Видалити подію"
                          className="p-1.5 rounded bg-[#2A1D20] hover:bg-[#41262A] text-[#D89393] hover:text-[#FFACAC] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SECTION: DICTIONARIES */}
      {section === 'dictionaries' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'brigades', label: `Бригади (${brigades.length})` },
                { id: 'munitions', label: `Засоби ураження (${munitions.length})` },
                { id: 'crews', label: `Екіпажі (${crews.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDictKey(item.id);
                  setEditingDictIdx(null);
                  setNewDictValue('');
                }}
                className={`px-3 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                  dictKey === item.id
                    ? 'bg-[#283529] border-[#6C8E59] text-[#ECF4E6]'
                    : 'bg-[#1A222A] border-[#2E3A46] text-[#9FB2C3] hover:text-[#E2ECF4]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAddDictItem} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={100}
              value={newDictValue}
              onChange={(e) => setNewDictValue(e.target.value)}
              placeholder={
                dictKey === 'brigades'
                  ? 'Нова бригада / підрозділ...'
                  : dictKey === 'munitions'
                  ? 'Новий засіб ураження...'
                  : 'Новий екіпаж / позивний...'
              }
              className="tactical-input flex-1 rounded px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={isSavingDict || !newDictValue.trim()}
              className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Додати</span>
            </button>
          </form>

          <div className="border border-[#2E3A46] rounded divide-y divide-[#26303A] max-h-[280px] overflow-y-auto">
            {activeDictItems.length === 0 ? (
              <div className="py-5 text-center text-[#7E92A4]">Довідник порожній.</div>
            ) : (
              activeDictItems.map((val, idx) => (
                <div
                  key={`${dictKey}-${idx}-${val}`}
                  className="px-3 py-2 bg-[#171E25]/80 hover:bg-[#1E2730] flex items-center justify-between gap-2"
                >
                  {editingDictIdx === idx ? (
                    <div className="flex items-center gap-2 flex-1">
                      <input
                        type="text"
                        maxLength={100}
                        value={editingDictText}
                        onChange={(e) => setEditingDictText(e.target.value)}
                        className="tactical-input flex-1 rounded px-2 py-1 text-xs"
                        autoFocus
                      />
                      <button
                        type="button"
                        disabled={isSavingDict || !editingDictText.trim()}
                        onClick={() => handleSaveDictRename(idx)}
                        className="p-1.5 rounded bg-[#2B3D2C] text-[#BCE6B8] cursor-pointer"
                        title="Зберегти"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDictIdx(null);
                          setEditingDictText('');
                        }}
                        className="p-1.5 rounded bg-[#26303A] text-[#B8C7D4] cursor-pointer"
                        title="Скасувати"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="text-xs text-[#E4EDE2] truncate">{val}</span>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isSavingDict}
                          onClick={() => {
                            setEditingDictIdx(idx);
                            setEditingDictText(val);
                          }}
                          title="Перейменувати"
                          className="p-1.5 rounded bg-[#212C36] hover:bg-[#2C3B48] text-[#B7CCE0] hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSavingDict}
                          onClick={() => handleRemoveDictItem(idx)}
                          title="Видалити з довідника"
                          className="p-1.5 rounded bg-[#2A1D20] hover:bg-[#41262A] text-[#D89393] hover:text-[#FFACAC] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
