import React, { useMemo, useState } from 'react';
import { Clock, Search, Trash2 } from 'lucide-react';
import { ChannelStatus, EventCategory, EventLogEntry, MissionConfig } from '../types';

interface EventFeedAndCombatLogProps {
  mission: MissionConfig;
  channels: ChannelStatus[];
  events: EventLogEntry[];
  googleConnected: boolean;
  googleSheetName: string | null;
  unsyncedCount: number;
  lastExcelImportAt: string | null;
  canEditChannels?: boolean;
  canUseGoogleSheets?: boolean;
  canImportExcel?: boolean;
  canClearEvents?: boolean;
  onCycleChannel: (id: string) => void;
  onOpenGoogleModal: () => void;
  onOpenExcelModal: () => void;
  onClearEvents: () => void;
}

const CATEGORY_FILTERS: Array<{ id: 'all' | EventCategory; label: string }> = [
  { id: 'all', label: 'Всі події' },
  { id: 'екіпажі', label: 'Залучено екіпажів' },
  { id: 'засіб', label: 'Засіб ураження' },
  { id: 'відправлено', label: 'Відправлено' },
  { id: 'влучання', label: 'Влучання в ціль' },
  { id: 'не влучання', label: 'НЕ влучання в ціль' },
  { id: 'імпорт', label: 'Excel' },
  { id: 'синхронізація', label: 'Google Таблиці' },
  { id: 'тривога', label: 'Тривога' },
];

const CATEGORY_LABELS: Record<EventCategory, string> = {
  екіпажі: 'Залучено екіпажів',
  засіб: 'Засіб ураження',
  відправлено: 'Відправлено',
  влучання: 'Влучання в ціль',
  'не влучання': 'НЕ влучання в ціль',
  виліт: 'Відправлено',
  ураження: 'Влучання в ціль',
  боєприпас: 'Засіб ураження',
  тривога: 'Тривога',
  імпорт: 'Excel',
  синхронізація: 'Google Таблиці',
  система: 'Система',
};

function matchesCategoryFilter(
  evCategory: EventCategory,
  filter: 'all' | EventCategory
): boolean {
  if (filter === 'all') return true;
  if (evCategory === filter) return true;
  if (filter === 'відправлено' && evCategory === 'виліт') return true;
  if (filter === 'влучання' && evCategory === 'ураження') return true;
  if (filter === 'засіб' && evCategory === 'боєприпас') return true;
  return false;
}

export const EventFeedAndCombatLog: React.FC<EventFeedAndCombatLogProps> = ({
  mission,
  channels,
  events,
  googleConnected,
  googleSheetName,
  unsyncedCount,
  lastExcelImportAt,
  canEditChannels = true,
  canUseGoogleSheets = true,
  canImportExcel = true,
  canClearEvents = true,
  onCycleChannel,
  onOpenGoogleModal,
  onOpenExcelModal,
  onClearEvents,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | EventCategory>('all');
  const [brigadeFilter, setBrigadeFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const eventBrigades = useMemo(() => {
    const set = new Set<string>();
    events.forEach((ev) => {
      if (ev.brigade) set.add(ev.brigade);
    });
    return Array.from(set);
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (!matchesCategoryFilter(ev.category, categoryFilter)) return false;
      if (brigadeFilter !== 'all' && ev.brigade !== brigadeFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          ev.title.toLowerCase().includes(q) ||
          ev.details.toLowerCase().includes(q) ||
          (ev.brigade || '').toLowerCase().includes(q) ||
          (ev.munition || '').toLowerCase().includes(q) ||
          (ev.missionId || '').toLowerCase().includes(q) ||
          (ev.missionName || '').toLowerCase().includes(q) ||
          (ev.coordinates || '').toLowerCase().includes(q) ||
          (ev.crew || '').toLowerCase().includes(q) ||
          CATEGORY_LABELS[ev.category].toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [events, categoryFilter, brigadeFilter, searchTerm]);

  const severityTextColor = (sev: EventLogEntry['severity']) => {
    switch (sev) {
      case 'success':
        return 'text-[#7DD488]';
      case 'warning':
        return 'text-[#E5B85C]';
      case 'alert':
        return 'text-[#F07373]';
      default:
        return 'text-[#DCE5D8]';
    }
  };

  const eventAccentBorder = (ev: EventLogEntry) => {
    if (ev.category === 'влучання' || ev.category === 'ураження' || ev.severity === 'success') {
      return 'border-l-2 border-l-[#57C96B]';
    }
    if (ev.category === 'не влучання' || ev.severity === 'warning') {
      return 'border-l-2 border-l-[#E5B85C]';
    }
    if (ev.category === 'тривога' || ev.severity === 'alert') {
      return 'border-l-2 border-l-[#EE6C6C]';
    }
    if (ev.category === 'відправлено' || ev.category === 'виліт') {
      return 'border-l-2 border-l-[#86A868]';
    }
    if (ev.category === 'екіпажі' || ev.category === 'засіб' || ev.category === 'боєприпас') {
      return 'border-l-2 border-l-[#6B93B5]';
    }
    return 'border-l-2 border-l-transparent';
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
      {/* Left: ЛОГ БОЮ */}
      <div className="lg:col-span-4 tactical-slate-panel rounded flex flex-col">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#323E4B]">
          <h2 className="text-sm font-semibold tracking-wide text-[#DCE4EC] uppercase">
            Лог бою
          </h2>
          <span className="text-[11px] text-[#8E9EAD]">Канали та обмін</span>
        </div>

        <div className="p-3 space-y-1.5 text-sm flex-1">
          {channels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              disabled={!canEditChannels}
              onClick={() => {
                if (canEditChannels) onCycleChannel(ch.id);
              }}
              title={canEditChannels ? 'Натисніть для зміни стану каналу' : 'Тільки перегляд'}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded bg-[#1C232B] border border-transparent transition-colors text-left ${
                canEditChannels
                  ? 'hover:bg-[#242E38] hover:border-[#3A4857] cursor-pointer'
                  : 'cursor-default opacity-90'
              }`}
            >
              <span className="text-[#D2DCE6] font-medium">{ch.label}</span>
              <span
                className={`text-xs font-semibold ${
                  ch.state === 'ok'
                    ? 'text-[#57C96B]'
                    : ch.state === 'warning'
                    ? 'text-[#E3B448]'
                    : 'text-[#EE6C6C]'
                }`}
              >
                {ch.statusText}
              </span>
            </button>
          ))}

          {(canUseGoogleSheets || canImportExcel) && (
            <div className="pt-2 mt-2 border-t border-[#2E3A47] space-y-1.5">
              {canUseGoogleSheets && (
                <button
                  type="button"
                  onClick={onOpenGoogleModal}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded bg-[#1C232B] hover:bg-[#242E38] border border-[#2F3B47] transition-colors text-left cursor-pointer"
                >
                  <span className="text-[#D2DCE6] text-xs font-medium truncate pr-2">
                    Google Таблиця {googleSheetName ? `(${googleSheetName})` : ''}
                  </span>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      googleConnected ? 'text-[#57C96B]' : 'text-[#E3B448]'
                    }`}
                  >
                    {googleConnected
                      ? unsyncedCount > 0
                        ? `Очікує: ${unsyncedCount}`
                        : 'Підключено'
                      : 'Підключити'}
                  </span>
                </button>
              )}

              {canImportExcel && (
                <button
                  type="button"
                  onClick={onOpenExcelModal}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded bg-[#1C232B] hover:bg-[#242E38] border border-[#2F3B47] transition-colors text-left cursor-pointer"
                >
                  <span className="text-[#D2DCE6] text-xs font-medium">
                    Імпорт Excel (.xlsx / .csv)
                  </span>
                  <span className="text-xs font-mono-tabular text-[#89B4D8]">
                    {lastExcelImportAt ? lastExcelImportAt : 'Відкрити'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: СТРІЧКА ПОДІЙ (Журнал подій на головному екрані) */}
      <div className="lg:col-span-8 tactical-slate-panel rounded flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#323E4B]">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-sm font-semibold tracking-wide text-[#DCE4EC] uppercase">
              Стрічка подій
            </h2>
            <span className="text-xs font-mono-tabular text-[#95A6B5]">
              Записів: {filteredEvents.length}
            </span>
            <span className="px-2 py-0.5 rounded bg-[#1B222A] border border-[#354452] text-[11px] font-mono-tabular text-[#B6D6A6]">
              {mission.id} · {mission.coordinates}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {eventBrigades.length > 0 && (
              <select
                aria-label="Фільтр за бригадою у стрічці подій"
                value={brigadeFilter}
                onChange={(e) => setBrigadeFilter(e.target.value)}
                className="tactical-input rounded px-2 py-1 text-xs cursor-pointer"
              >
                <option value="all">Всі бригади</option>
                {eventBrigades.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7F8E9E] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Бригада, засіб, подія..."
                className="tactical-input rounded pl-8 pr-2.5 py-1 text-xs w-44 sm:w-52"
              />
            </div>
            {canClearEvents && events.length > 0 && (
              <button
                type="button"
                onClick={onClearEvents}
                title="Очистити стрічку подій"
                className="p-1.5 rounded bg-[#212932] hover:bg-[#312326] border border-[#354250] hover:border-[#784343] text-[#9EB0C0] hover:text-[#F09999] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Strip aligned with 6-column section */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-[#2B3642] overflow-x-auto">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                categoryFilter === cat.id
                  ? 'bg-[#46543A] text-[#F1F6EB] border border-[#677A56]'
                  : 'bg-[#1B222A] text-[#9EB0C0] hover:text-[#E2EAF0] border border-transparent'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Scrollable Event List */}
        <div className="max-h-[250px] overflow-y-auto divide-y divide-[#28323D]">
          {filteredEvents.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#8D9DAB]">
              Подій за обраним фільтром не знайдено. Зафіксуйте дію на панелі вище або
              імпортуйте Excel-файл.
            </div>
          ) : (
            filteredEvents.map((ev) => (
              <div
                key={ev.id}
                className={`px-3.5 py-2 hover:bg-[#222B35] transition-colors flex items-center justify-between gap-3 text-xs ${eventAccentBorder(
                  ev
                )}`}
              >
                <div className="min-w-0 flex-1">
                  <span
                    className={`font-semibold truncate block ${severityTextColor(ev.severity)}`}
                    title={ev.details ? `${ev.title} — ${ev.details}` : ev.title}
                  >
                    {ev.title}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#95A7B8] whitespace-nowrap shrink-0">
                  <Clock className="w-3 h-3 text-[#708294]" />
                  <span>{ev.dateFormatted}</span>
                  <span className="text-[#D2DFEC] font-semibold">{ev.timeFormatted}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
};
