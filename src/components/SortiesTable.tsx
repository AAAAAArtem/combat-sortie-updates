import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Pencil,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { MissionConfig, SortieRecord } from '../types';

interface SortiesTableProps {
  mission: MissionConfig;
  sorties: SortieRecord[];
  brigades: string[];
  onDeleteSortie: (id: string) => void;
  onEditSortie?: (sortie: SortieRecord) => void;
  onExportExcel: () => void;
  onOpenExcelImport: () => void;
  onSyncUnsyncedToSheets: () => void;
  isSyncingSheets: boolean;
  canImportExcel?: boolean;
  canSyncGoogle?: boolean;
  canDeleteSortie?: (sortie: SortieRecord) => boolean;
  canEditSortie?: (sortie: SortieRecord) => boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const SortiesTable: React.FC<SortiesTableProps> = ({
  mission,
  sorties,
  brigades,
  onDeleteSortie,
  onEditSortie,
  onExportExcel,
  onOpenExcelImport,
  onSyncUnsyncedToSheets,
  isSyncingSheets,
  canImportExcel = true,
  canSyncGoogle = true,
  canDeleteSortie,
  canEditSortie,
  collapsible = false,
  collapsed = false,
  onToggleCollapse,
}) => {
  const [search, setSearch] = useState('');
  const [brigadeFilter, setBrigadeFilter] = useState('all');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return sorties.filter((s) => {
      if (brigadeFilter !== 'all' && s.brigade !== brigadeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          s.id.toLowerCase().includes(q) ||
          (s.missionId || mission.id).toLowerCase().includes(q) ||
          (s.missionName || mission.name).toLowerCase().includes(q) ||
          (s.sector || mission.coordinates).toLowerCase().includes(q) ||
          s.brigade.toLowerCase().includes(q) ||
          s.crew.toLowerCase().includes(q) ||
          s.munition.toLowerCase().includes(q) ||
          s.notes.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sorties, brigadeFilter, search, mission]);

  const unsyncedCount = sorties.filter((s) => !s.syncedToSheets).length;

  const isCollapsed = Boolean(collapsible && collapsed);

  return (
    <section className="tactical-slate-panel rounded overflow-hidden">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-4 ${
          isCollapsed ? 'py-2' : 'py-3 border-b border-[#323E4B]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase">
                Реєстр бойових вильотів
              </h2>
              {isCollapsed && (
                <span className="text-xs font-mono-tabular text-[#91A1B1]">
                  ({sorties.length})
                </span>
              )}
            </div>
            {!isCollapsed && (
              <p className="text-xs text-[#91A1B1] mt-0.5">
                Всі записи містять автоматично зафіксований час події · Показано {filtered.length} з{' '}
                {sorties.length}
              </p>
            )}
          </div>
          {collapsible && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!isCollapsed}
              title={isCollapsed ? 'Розгорнути реєстр бойових вильотів' : 'Згорнути реєстр бойових вильотів'}
              className="px-2 py-1 rounded bg-[#222B34] hover:bg-[#2E3B47] border border-[#3B4A59] text-[11px] font-medium text-[#C5D3DF] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {isCollapsed ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Розгорнути</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Згорнути</span>
                </>
              )}
            </button>
          )}
        </div>

        {!isCollapsed && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7F8E9E] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Пошук за місією, MGRS, БК..."
              className="tactical-input rounded pl-8 pr-2.5 py-1.5 text-xs w-56"
            />
          </div>

          <select
            aria-label="Фільтр по бригаді"
            value={brigadeFilter}
            onChange={(e) => setBrigadeFilter(e.target.value)}
            className="tactical-input rounded px-2.5 py-1.5 text-xs cursor-pointer"
          >
            <option value="all">Усі бригади</option>
            {brigades.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          {canImportExcel && (
            <button
              type="button"
              onClick={onOpenExcelImport}
              className="px-3 py-1.5 rounded bg-[#25313D] hover:bg-[#30404F] border border-[#425568] text-xs font-medium text-[#DFEAFA] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Імпорт Excel</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExportExcel}
            className="px-3 py-1.5 rounded bg-[#25313D] hover:bg-[#30404F] border border-[#425568] text-xs font-medium text-[#DFEAFA] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Експорт .xlsx</span>
          </button>

          {canSyncGoogle && (
            <button
              type="button"
              onClick={onSyncUnsyncedToSheets}
              disabled={isSyncingSheets}
              className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>
                {isSyncingSheets
                  ? 'Синхронізація...'
                  : `В Google Таблицю (${unsyncedCount})`}
              </span>
            </button>
          )}
        </div>
        )}
      </div>

      {!isCollapsed && (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#1A2128] text-[#98A7B6] border-b border-[#313D4A]">
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">ID</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">ID місії</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Назва місії</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Координати (MGRS)</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Час події</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Бригада</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Засіб ураження</th>
              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Відпр.</th>
              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Влучань</th>
              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Не влуч.</th>
              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Втрата</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Джерело / Таблиця</th>
              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Дії</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#28333E]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={13} className="py-10 text-center text-[#8B9AA8]">
                  Записів не знайдено. Зафіксуйте перший бойовий виліт на панелі вище або імпортуйте
                  Excel.
                </td>
              </tr>
            ) : (
              filtered.map((s) => (
                <tr key={s.id} className="hover:bg-[#222B34] transition-colors">
                  <td className="py-2 px-3 font-mono-tabular text-[#8EA2B4] whitespace-nowrap">
                    {s.id}
                  </td>
                  <td className="py-2 px-3 font-mono-tabular font-semibold text-[#A9DF8A] whitespace-nowrap">
                    {s.missionId || mission.id}
                  </td>
                  <td className="py-2 px-3 text-[#DFE8DF] max-w-[200px] truncate" title={s.missionName || mission.name}>
                    {s.missionName || mission.name}
                  </td>
                  <td className="py-2 px-3 font-mono-tabular text-[#B6D8EA] whitespace-nowrap">
                    {s.sector || mission.coordinates}
                  </td>
                  <td
                    className="py-2 px-3 font-mono-tabular text-[#D9E6CF] font-medium whitespace-nowrap"
                    title={
                      s.sortieTime && s.sortieTime !== s.entryTimeFormatted
                        ? `Час вильоту: ${s.sortieTime}`
                        : undefined
                    }
                  >
                    {s.entryTimeFormatted || s.sortieTime}
                  </td>
                  <td className="py-2 px-3 font-semibold text-[#E2EAE0] whitespace-nowrap">
                    {s.brigade}
                  </td>
                  <td className="py-2 px-3 text-[#C8D3DD] whitespace-nowrap">{s.munition}</td>
                  <td className="py-2 px-3 text-right font-mono-tabular text-[#D0DBE5]">
                    {s.dispatchedSorties}
                  </td>
                  <td className="py-2 px-3 text-right font-mono-tabular font-semibold text-[#84D68E]">
                    {s.completedHits}
                  </td>
                  <td className="py-2 px-3 text-right font-mono-tabular font-semibold text-[#E2B46D]">
                    {s.missedHits || 0}
                  </td>
                  {(() => {
                    const loss = Math.max(
                      0,
                      (s.dispatchedSorties || 0) - (s.completedHits || 0) - (s.missedHits || 0)
                    );
                    return (
                      <td
                        className={`py-2 px-3 text-right font-mono-tabular font-semibold ${
                          loss > 0 ? 'text-[#E88B8B]' : 'text-[#7F91A3]'
                        }`}
                      >
                        {loss}
                      </td>
                    );
                  })()}
                  <td className="py-2 px-3 whitespace-nowrap">
                    <div className="text-[#AEBECA]">{s.source}</div>
                    <div
                      className={`text-[11px] font-medium ${
                        s.syncedToSheets ? 'text-[#67C778]' : 'text-[#D6A64E]'
                      }`}
                    >
                      {s.syncedToSheets ? 'У Google Таблиці' : 'Очікує запису'}
                    </div>
                    {(s.hasCorrection || s.notes?.includes('[КОРИГУВАННЯ')) && (
                      <div
                        title={s.lastCorrectionNote || s.notes}
                        className="mt-0.5 text-[10px] font-semibold text-[#F0B482] tracking-wide"
                      >
                        КОРИГУВАННЯ
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {(() => {
                      const allowDelete = canDeleteSortie ? canDeleteSortie(s) : true;
                      const allowEdit = Boolean(onEditSortie && canEditSortie?.(s));
                      if (!allowDelete && !allowEdit) {
                        return (
                          <span
                            title="Видалення заборонено для вашої ролі або для завершеної місії"
                            className="inline-block px-1.5 py-0.5 text-[11px] text-[#667788] select-none"
                          >
                            —
                          </span>
                        );
                      }
                      return pendingDeleteId === s.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSortie(s.id);
                              setPendingDeleteId(null);
                            }}
                            className="px-2 py-1 rounded bg-[#7E2D2D] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Підтвердити
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(null)}
                            className="px-2 py-1 rounded bg-[#2A343F] text-[#C8D4E0] text-[11px] cursor-pointer"
                          >
                            Ні
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          {allowEdit && (
                            <button
                              type="button"
                              onClick={() => onEditSortie?.(s)}
                              title="Редагувати запис у базі даних (Адмін)"
                              className="p-1.5 rounded hover:bg-[#293744] text-[#8FA1B2] hover:text-[#BCE0FF] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(s.id)}
                              title="Видалити запис"
                              className="p-1.5 rounded hover:bg-[#3A2527] text-[#8FA1B2] hover:text-[#EE8787] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      )}
    </section>
  );
};
