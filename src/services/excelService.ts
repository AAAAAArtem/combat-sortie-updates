import * as XLSX from 'xlsx';
import { EventLogEntry, MissionConfig, SortieOutcome, SortieRecord } from '../types';
import { formatDateTimeUa } from '../utils/time';

export interface ParsedExcelPreview {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  mappedSorties: SortieRecord[];
}

function toNum(value: unknown): number {
  if (typeof value === 'number' && !Number.isNaN(value)) return Math.max(0, Math.round(value));
  const cleaned = String(value ?? '').replace(/[^\d.-]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
}

function safeExcelCell(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  const first = str[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return `'${str}`;
  }
  return str;
}

function findField(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    const exact = keys.find((k) => k.trim().toLowerCase() === candidate.toLowerCase());
    if (exact && row[exact] !== undefined && row[exact] !== null) {
      return String(row[exact]).trim();
    }
  }
  for (const candidate of candidates) {
    const partial = keys.find((k) => k.trim().toLowerCase().includes(candidate.toLowerCase()));
    if (partial && row[partial] !== undefined && row[partial] !== null) {
      return String(row[partial]).trim();
    }
  }
  return '';
}

function normalizeOutcome(raw: string): SortieOutcome {
  const text = raw.toLowerCase();
  if (text.includes('ураж') || text.includes('влуч') || text.includes('hit')) return 'Ціль уражено';
  if (text.includes('поверн') || text.includes('rtb')) return 'Повернення БпЛА';
  if (text.includes('втрат') || text.includes('lost')) return 'Втрата борту';
  if (text.includes('зрив') || text.includes('cancel')) return 'Зрив завдання';
  if (text.includes('трива') || text.includes('active')) return 'Виліт триває';
  return 'Ціль уражено';
}

export async function parseExcelFile(
  file: File,
  targetSheetName?: string,
  defaultMission?: MissionConfig
): Promise<ParsedExcelPreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    throw new Error('Файл Excel не містить жодного аркуша.');
  }

  const selectedSheet =
    targetSheetName && sheetNames.includes(targetSheetName) ? targetSheetName : sheetNames[0];
  const worksheet = workbook.Sheets[selectedSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: false,
  });

  const headers = rawRows.length > 0 ? Object.keys(rawRows[0]) : [];
  const importNow = new Date();
  const importIso = importNow.toISOString();
  const importFormatted = formatDateTimeUa(importNow);

  const mappedSorties: SortieRecord[] = rawRows
    .filter((row) => Object.values(row).some((val) => String(val ?? '').trim() !== ''))
    .map((row, index) => {
      const missionId =
        findField(row, ['id місії', 'mission id', 'код місії']) ||
        defaultMission?.id ||
        'EVT-003';
      const missionName =
        findField(row, ['назва місії', 'місія', 'mission name', 'mission']) ||
        defaultMission?.name ||
        'Колективне ураження позиції';
      const brigade =
        findField(row, ['бригада', 'підрозділ', 'brigade', 'unit']) || '161 ОМБр';
      const crew =
        findField(row, ['екіпаж', 'пілот', 'crew', 'pilot', 'позивний']) || 'Пілот 1';
      const munition =
        findField(row, ['боєприпас', 'бпла', 'бк', 'засіб', 'munition', 'drone', 'ammo']) ||
        'фпв опто';
      const sortieTime =
        findField(row, ['час події', 'час вильоту', 'час занесення', 'дата', 'виліт', 'time', 'date']) ||
        importFormatted;
      const sector =
        findField(row, ['координати', 'mgrs', 'сектор', 'напрямок', 'sector', 'target']) ||
        defaultMission?.coordinates ||
        '37T CP 29261 03443';
      const inSectorRaw =
        findField(row, ['в смузі', 'у смузі', 'смуга бригади', 'in sector']) ||
        defaultMission?.inSector ||
        '';
      const notes = findField(row, ['примітка', 'коментар', 'опис', 'notes', 'comment']);
      const outcomeRaw = findField(row, ['результат', 'статус', 'outcome', 'status']);

      const dispatchedRaw = findField(row, ['відправлено вильотів', 'відправлено', 'dispatched']);
      const dispatchedSorties = dispatchedRaw === '' ? 1 : toNum(dispatchedRaw);

      const dispatchedAmmoRaw = findField(row, [
        'відправлено бк',
        'бк відправлено',
        'dispatched ammo',
      ]);
      const dispatchedAmmo =
        dispatchedAmmoRaw === '' ? dispatchedSorties : toNum(dispatchedAmmoRaw);

      const completedRaw = findField(row, [
        'відпрацьовано вильотів',
        'відпрацьовано',
        'влучань в ціль',
        'влучання в ціль',
        'completed',
      ]);
      const completedSorties = completedRaw === '' ? dispatchedSorties : toNum(completedRaw);

      const completedHits = toNum(
        findField(row, [
          'влучань в ціль',
          'влучання в ціль',
          'влучань',
          'уражень',
          'уражено',
          'влучання',
          'hits',
        ])
      );
      const missedHits = toNum(
        findField(row, ['не влучань в ціль', 'не влучання', 'промах', 'missed'])
      );
      const randSuffix = Math.random().toString(36).slice(2, 6);

      return {
        id: `XLS-${Date.now().toString().slice(-5)}-${randSuffix}-${index + 1}`,
        missionId,
        missionName,
        entryTimestamp: importIso,
        entryTimeFormatted: importFormatted,
        sortieTime,
        brigade,
        crew,
        munition,
        dispatchedSorties,
        dispatchedAmmo,
        completedSorties,
        completedHits,
        missedHits,
        outcome: normalizeOutcome(outcomeRaw),
        sector,
        inSector: inSectorRaw || undefined,
        notes,
        source: 'Excel імпорт',
        syncedToSheets: false,
      };
    });

  return {
    fileName: file.name,
    sheetNames,
    selectedSheet,
    headers,
    rawRows,
    mappedSorties,
  };
}

export function exportSortiesToExcel(
  sorties: SortieRecord[],
  events: EventLogEntry[],
  mission?: MissionConfig,
  fileName = `oblik-vylotiv-${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const sortieSheetData = sorties.map((s) => {
    const rowMissionId = s.missionId || mission?.id || 'EVT-003';
    const isActiveMissionRow = Boolean(mission && rowMissionId === mission.id);
    const statusLabel =
      isActiveMissionRow && mission?.targetStatus && mission.targetStatus !== 'Активна'
        ? mission.targetStatus
        : s.outcome;

    const loss = Math.max(
      0,
      (s.dispatchedSorties || 0) - (s.completedHits || 0) - (s.missedHits || 0)
    );

    return {
      ID: safeExcelCell(s.id),
      'ID місії': safeExcelCell(rowMissionId),
      'Назва місії': safeExcelCell(s.missionName || mission?.name || ''),
      'Координати (MGRS)': safeExcelCell(s.sector || mission?.coordinates || ''),
      'В смузі': safeExcelCell(s.inSector || (isActiveMissionRow ? mission?.inSector || '' : '')),
      'Час події': safeExcelCell(s.entryTimeFormatted || s.sortieTime),
      Бригада: safeExcelCell(s.brigade),
      'Екіпаж / Пілот': safeExcelCell(s.crew),
      'Засіб ураження': safeExcelCell(s.munition),
      'Відправлено вильотів': s.dispatchedSorties,
      'Відправлено БК': s.dispatchedAmmo,
      'Відпрацьовано вильотів': s.completedSorties,
      'Влучань в ціль': s.completedHits,
      'НЕ влучань в ціль': s.missedHits || 0,
      Втрата: loss,
      'Статус місії / Результат': safeExcelCell(statusLabel),
      Примітка: safeExcelCell(s.notes),
      Джерело: safeExcelCell(s.source),
      'Google Таблиця': s.syncedToSheets ? 'Синхронізовано' : 'Локально',
    };
  });

  const eventSheetData = events.map((e) => ({
    Дата: safeExcelCell(e.dateFormatted),
    'Час фіксації': safeExcelCell(e.timeFormatted),
    'ID місії': safeExcelCell(e.missionId || mission?.id || ''),
    'Координати (MGRS)': safeExcelCell(e.coordinates || mission?.coordinates || ''),
    Категорія: safeExcelCell(e.category),
    Подія: safeExcelCell(e.title),
    Деталі: safeExcelCell(e.details),
    Бригада: safeExcelCell(e.brigade || ''),
    'Засіб ураження': safeExcelCell(e.munition || ''),
    Екіпаж: safeExcelCell(e.crew || ''),
  }));

  const wb = XLSX.utils.book_new();
  const wsSorties = XLSX.utils.json_to_sheet(sortieSheetData);
  const wsEvents = XLSX.utils.json_to_sheet(eventSheetData);

  XLSX.utils.book_append_sheet(wb, wsSorties, 'Вильоти');
  XLSX.utils.book_append_sheet(wb, wsEvents, 'Журнал подій');

  XLSX.writeFile(wb, fileName);
}

export function downloadExcelImportTemplate(mission?: MissionConfig): void {
  const missionId = mission?.id || 'EVT-003';
  const missionName = mission?.name || 'Колективне ураження позиції';
  const coords = mission?.coordinates || '37T CP 29261 03443';

  const sampleRows = [
    {
      'ID місії': missionId,
      'Назва місії': missionName,
      'Координати (MGRS)': coords,
      'Час події': formatDateTimeUa(new Date()),
      Бригада: '161 ОМБр',
      'Екіпаж / Пілот': 'Пілот 1 (Сокіл)',
      'Засіб ураження': 'фпв опто',
      'Відправлено вильотів': 2,
      'Відправлено БК': 2,
      'Відпрацьовано вильотів': 2,
      Уражень: 1,
      'Не влучання': 0,
      Результат: 'Ціль уражено',
      Примітка: 'Колективне ураження позиції',
    },
    {
      'ID місії': missionId,
      'Назва місії': missionName,
      'Координати (MGRS)': coords,
      'Час події': formatDateTimeUa(new Date()),
      Бригада: '31 ОМБр',
      'Екіпаж / Пілот': 'Пілот 2 (Беркут)',
      'Засіб ураження': 'скид мавік',
      'Відправлено вильотів': 1,
      'Відправлено БК': 3,
      'Відпрацьовано вильотів': 1,
      Уражень: 1,
      'Не влучання': 0,
      Результат: 'Ціль уражено',
      Примітка: 'Контроль цілі підтверджено',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Шаблон_вильотів');
  XLSX.writeFile(wb, 'shablon-importu-vylotiv.xlsx');
}
