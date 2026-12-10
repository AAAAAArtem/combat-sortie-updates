export interface DriveFolderItem {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface DriveUpdateCheckResult {
  status: 'available' | 'up-to-date' | 'empty';
  remoteVersion?: string;
  fileId?: string;
  fileName?: string;
  fileSize?: number;
  sha512?: string;
  releaseNotes?: string;
  message: string;
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';

export function extractDriveFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return '';
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function parseLatestYml(text: string): {
  version?: string;
  fileName?: string;
  sha512?: string;
  releaseNotes?: string;
} {
  const versionMatch = text.match(/^\s*version:\s*['"]?([^\s'"]+)['"]?/m);
  const pathMatch = text.match(/^\s*path:\s*['"]?([^\r\n'"]+)['"]?/m);
  const urlMatch = text.match(/^\s*-\s*url:\s*['"]?([^\r\n'"]+)['"]?/m);
  const shaMatch = text.match(/^\s*sha512:\s*['"]?([^\s'"]+)['"]?/m);
  const notesMatch = text.match(/releaseNotes:\s*\|\s*\r?\n([\s\S]*)$/m);

  const shaRaw = shaMatch ? shaMatch[1].trim() : undefined;
  const sha512 =
    shaRaw && shaRaw !== 'GENERATE_WITH_ELECTRON_BUILDER' ? shaRaw : undefined;

  const releaseNotes = notesMatch
    ? notesMatch[1]
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s{2}/, '').trimEnd())
        .filter((line) => line.trim().length > 0)
        .join('\n')
    : undefined;

  return {
    version: versionMatch ? versionMatch[1].trim() : undefined,
    fileName: (pathMatch?.[1] || urlMatch?.[1])?.trim(),
    sha512,
    releaseNotes,
  };
}

async function driveFetchJson<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('401: Сесія Google завершилася. Увійдіть через Google ще раз.');
    }
    if (res.status === 404) {
      throw new Error('Папку або файл на Google Диску не знайдено. Перевірте посилання та права доступу.');
    }
    const text = await res.text().catch(() => '');
    throw new Error(`Помилка Google Drive (HTTP ${res.status}): ${text.slice(0, 160)}`);
  }
  return (await res.json()) as T;
}

export async function listDriveFolders(accessToken: string): Promise<DriveFolderItem[]> {
  const q = "mimeType='application/vnd.google-apps.folder' and trashed=false";
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '50',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await driveFetchJson<{ files?: DriveFolderItem[] }>(
    `${DRIVE_API}?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function createDriveUpdateFolder(
  accessToken: string,
  folderName = 'CombatSortieCenter-Updates'
): Promise<DriveFolderItem> {
  return driveFetchJson<DriveFolderItem>(DRIVE_API, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
}

export async function checkGoogleDriveUpdate(
  accessToken: string,
  folderIdOrUrl: string,
  currentVersion: string
): Promise<DriveUpdateCheckResult> {
  const folderId = extractDriveFolderId(folderIdOrUrl);
  if (!folderId) {
    throw new Error('Вкажіть коректну папку або посилання на папку Google Диска.');
  }

  const safeFolderId = folderId.replace(/'/g, '');
  const params = new URLSearchParams({
    q: `'${safeFolderId}' in parents and trashed=false`,
    fields: 'files(id,name,size,modifiedTime,mimeType)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const data = await driveFetchJson<{
    files?: Array<{ id: string; name: string; size?: string; modifiedTime?: string }>;
  }>(`${DRIVE_API}?${params.toString()}`, accessToken);

  const files = data.files || [];
  if (files.length === 0) {
    return {
      status: 'empty',
      message:
        'Папка оновлень на Google Диску порожня. Завантажте туди CombatSortieCenter-Setup-X.Y.Z.exe (і latest.yml).',
    };
  }

  const latestYmlFile = files.find((f) => f.name.toLowerCase() === 'latest.yml');
  const exeFiles = files.filter((f) => f.name.toLowerCase().endsWith('.exe'));

  let remoteVersion: string | undefined;
  let targetExe: { id: string; name: string; size?: string } | undefined;
  let sha512: string | undefined;
  let releaseNotes: string | undefined;

  if (latestYmlFile) {
    const ymlRes = await fetch(
      `${DRIVE_API}/${encodeURIComponent(latestYmlFile.id)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' }
    );
    if (ymlRes.ok) {
      const ymlText = await ymlRes.text();
      const parsed = parseLatestYml(ymlText);
      remoteVersion = parsed.version;
      sha512 = parsed.sha512;
      releaseNotes = parsed.releaseNotes;
      if (parsed.fileName) {
        targetExe = exeFiles.find(
          (f) => f.name.toLowerCase() === parsed.fileName!.toLowerCase()
        );
      }
      if (!targetExe && remoteVersion) {
        targetExe = exeFiles.find((f) => f.name.includes(remoteVersion!));
      }
    }
  }

  // Fallback: pick highest semver .exe filename in folder (e.g. CombatSortieCenter-Setup-1.0.3.exe)
  if (!remoteVersion || !targetExe) {
    const withVer = exeFiles
      .map((f) => {
        const m = f.name.match(/(\d+\.\d+\.\d+)/);
        return m ? { file: f, version: m[1] } : null;
      })
      .filter((x): x is { file: { id: string; name: string; size?: string }; version: string } =>
        Boolean(x)
      )
      .sort((a, b) => compareSemver(b.version, a.version));

    if (withVer.length > 0) {
      if (!remoteVersion || compareSemver(withVer[0].version, remoteVersion) > 0) {
        remoteVersion = withVer[0].version;
        targetExe = withVer[0].file;
        sha512 = undefined;
      } else if (!targetExe) {
        targetExe = withVer[0].file;
      }
    }
  }

  if (!remoteVersion) {
    return {
      status: 'empty',
      message:
        'У папці Google Диска не знайдено latest.yml або файлу CombatSortieCenter-Setup-X.Y.Z.exe.',
    };
  }

  if (compareSemver(remoteVersion, currentVersion) > 0) {
    if (!targetExe) {
      return {
        status: 'available',
        remoteVersion,
        releaseNotes,
        message: `Знайдено версію v${remoteVersion} у latest.yml, але файл .exe ще не завантажено в цю папку Google Диска.`,
      };
    }
    const sizeNum = targetExe.size ? parseInt(targetExe.size, 10) || undefined : undefined;
    return {
      status: 'available',
      remoteVersion,
      fileId: targetExe.id,
      fileName: targetExe.name,
      fileSize: sizeNum,
      sha512,
      releaseNotes,
      message: `Доступне оновлення v${remoteVersion} (${targetExe.name}) на Google Диску.`,
    };
  }

  return {
    status: 'up-to-date',
    remoteVersion,
    releaseNotes,
    message: `Встановлено актуальну версію v${currentVersion} (на Google Диску: v${remoteVersion}).`,
  };
}

export function buildDriveDownloadUrl(fileId: string): string {
  return `${DRIVE_API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
}

export async function downloadDriveFileInBrowser(
  accessToken: string,
  fileId: string,
  fileName: string
): Promise<void> {
  const res = await fetch(buildDriveDownloadUrl(fileId), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Не вдалося завантажити ${fileName} (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
