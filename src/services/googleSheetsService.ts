import { GoogleSheetFile, SortieOutcome, SortieRecord } from '../types';
import { formatDateTimeUa } from '../utils/time';

export const SHEET_HEADERS = [
  'ID',
  'ID місії',
  'Назва місії',
  'Координати (MGRS)',
  'Час події',
  'Бригада',
  'Екіпаж / Пілот',
  'Засіб ураження',
  'Відправлено вильотів',
  'Відправлено БК',
  'Відпрацьовано вильотів',
  'Влучань в ціль',
  'НЕ влучань в ціль',
  'Втрата',
  'Статус місії / Результат',
  'Примітка',
  'Джерело',
];

async function handleGoogleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let errorMessage = `Помилка Google API (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error?.message) {
        errorMessage = errBody.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(errorMessage);
  }
  return res.json() as Promise<T>;
}

export async function listDriveSpreadsheets(accessToken: string): Promise<GoogleSheetFile[]> {
  const query = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=30`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await handleGoogleResponse<{ files?: GoogleSheetFile[] }>(res);
  return data.files || [];
}

export async function getSpreadsheetTabs(
  accessToken: string,
  spreadsheetId: string
): Promise<{ title: string; tabs: string[] }> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties.title`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await handleGoogleResponse<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(res);

  const tabs = (data.sheets || [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));

  return {
    title: data.properties?.title || 'Без назви',
    tabs,
  };
}

export async function createCombatSpreadsheet(
  accessToken: string,
  spreadsheetTitle: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; sheetTab: string }> {
  const sheetTab = 'Облік_вильотів';
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: spreadsheetTitle },
      sheets: [{ properties: { title: sheetTab } }],
    }),
  });

  const created = await handleGoogleResponse<{
    spreadsheetId: string;
    spreadsheetUrl: string;
  }>(createRes);

  // Write header row into newly created tab
  const range = `${sheetTab}!A1:Q1`;
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      created.spreadsheetId
    )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [SHEET_HEADERS] }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
    sheetTab,
  };
}

export function sortieToRow(s: SortieRecord): (string | number)[] {
  const loss = Math.max(
    0,
    (s.dispatchedSorties || 0) - (s.completedHits || 0) - (s.missedHits || 0)
  );
  return [
    s.id,
    s.missionId || 'EVT-003',
    s.missionName || '',
    s.sector,
    s.entryTimeFormatted || s.sortieTime,
    s.brigade,
    s.crew,
    s.munition,
    s.dispatchedSorties,
    s.dispatchedAmmo,
    s.completedSorties,
    s.completedHits,
    s.missedHits || 0,
    loss,
    s.outcome,
    s.notes,
    s.source,
  ];
}

export async function ensureSheetHeaders(
  accessToken: string,
  spreadsheetId: string,
  sheetTab: string
): Promise<void> {
  const checkRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${sheetTab}!A1:Q1`)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const existing = await handleGoogleResponse<{ values?: string[][] }>(checkRes);
  if (!existing.values || existing.values.length === 0 || existing.values[0].length === 0) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${sheetTab}!A1:Q1`)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [SHEET_HEADERS] }),
      }
    );
  }
}

export async function appendSortiesToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTab: string,
  sorties: SortieRecord[]
): Promise<number> {
  if (sorties.length === 0) return 0;

  await ensureSheetHeaders(accessToken, spreadsheetId, sheetTab);

  const range = `${sheetTab}!A1`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: sorties.map(sortieToRow),
      }),
    }
  );

  await handleGoogleResponse(res);
  return sorties.length;
}

export async function overwriteSheetWithSorties(
  accessToken: string,
  spreadsheetId: string,
  sheetTab: string,
  sorties: SortieRecord[]
): Promise<number> {
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${sheetTab}!A1:Z5000`)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleGoogleResponse(clearRes);

  const rows = [SHEET_HEADERS, ...sorties.map(sortieToRow)];
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${sheetTab}!A1`)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: rows }),
    }
  );
  await handleGoogleResponse(updateRes);
  return sorties.length;
}

function normalizeOutcome(raw: string): SortieOutcome {
  const text = raw.toLowerCase();
  if (text.includes('ураж')) return 'Ціль уражено';
  if (text.includes('поверн')) return 'Повернення БпЛА';
  if (text.includes('втрат')) return 'Втрата борту';
  if (text.includes('зрив')) return 'Зрив завдання';
  if (text.includes('трива')) return 'Виліт триває';
  return 'Ціль уражено';
}

export async function readSortiesFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTab: string
): Promise<SortieRecord[]> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${sheetTab}!A1:R2000`)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  const data = await handleGoogleResponse<{ values?: string[][] }>(res);
  const rows = data.values || [];
  if (rows.length <= 1) return [];

  const headerRow = (rows[0] || []).map((h) => String(h || '').trim().toLowerCase());
  const isLegacyLayout = headerRow.some(
    (h) => h.includes('заявлено') || h.includes('залучено')
  );

  const nowIso = new Date().toISOString();
  const nowFormatted = formatDateTimeUa(new Date());

  return rows
    .slice(1)
    .filter((r) => r.some((cell) => String(cell || '').trim() !== ''))
    .map((r, idx) => {
      const id = String(r[0] || `GS-${Date.now()}-${idx + 1}`);
      const eventTime = String(r[4] || nowFormatted);
      if (isLegacyLayout) {
        return {
          id,
          missionId: String(r[1] || 'EVT-003'),
          missionName: String(r[2] || 'Колективне ураження позиції'),
          sector: String(r[3] || '37T CP 29261 03443'),
          entryTimestamp: nowIso,
          entryTimeFormatted: eventTime,
          sortieTime: eventTime,
          brigade: String(r[5] || '161 ОМБр'),
          crew: String(r[6] || 'Пілот 1'),
          munition: String(r[7] || 'фпв опто'),
          dispatchedSorties: Number(r[10]) || 0,
          dispatchedAmmo: Number(r[11]) || 0,
          completedSorties: Number(r[12]) || 0,
          completedHits: Number(r[13]) || 0,
          missedHits: Number(r[14]) || 0,
          outcome: normalizeOutcome(String(r[15] || '')),
          notes: String(r[16] || ''),
          source: 'Google Таблиця' as const,
          syncedToSheets: true,
          sheetsRowSyncedAt: nowFormatted,
        };
      }
      return {
        id,
        missionId: String(r[1] || 'EVT-003'),
        missionName: String(r[2] || 'Колективне ураження позиції'),
        sector: String(r[3] || '37T CP 29261 03443'),
        entryTimestamp: nowIso,
        entryTimeFormatted: eventTime,
        sortieTime: eventTime,
        brigade: String(r[5] || '161 ОМБр'),
        crew: String(r[6] || 'Пілот 1'),
        munition: String(r[7] || 'фпв опто'),
        dispatchedSorties: Number(r[8]) || 0,
        dispatchedAmmo: Number(r[9]) || 0,
        completedSorties: Number(r[10]) || 0,
        completedHits: Number(r[11]) || 0,
        missedHits: Number(r[12]) || 0,
        outcome: normalizeOutcome(String(r[14] || '')),
        notes: String(r[15] || ''),
        source: 'Google Таблиця' as const,
        syncedToSheets: true,
        sheetsRowSyncedAt: nowFormatted,
      };
    });
}
