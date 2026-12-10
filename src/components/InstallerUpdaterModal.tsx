import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FolderOpen,
  Laptop,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { isUsableUpdateFeedUrl } from '../config/releaseConfig';
import {
  downloadDesktopInstallerKit,
  TrustedSigningPublicConfig,
} from '../services/installerService';
import { UpdateStatusPayload } from '../types';
import { useBackdropClose } from '../utils/modalBackdrop';

const TRUSTED_SIGNING_STORAGE_KEY = 'csc_trusted_signing_public_v1';

function loadTrustedSigningConfig(): TrustedSigningPublicConfig {
  try {
    const raw = localStorage.getItem(TRUSTED_SIGNING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TrustedSigningPublicConfig;
      return {
        endpoint: parsed.endpoint || 'https://weu.codesigning.azure.net/',
        codeSigningAccountName: parsed.codeSigningAccountName || '',
        certificateProfileName: parsed.certificateProfileName || '',
        publisherName: parsed.publisherName || '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    endpoint: 'https://weu.codesigning.azure.net/',
    codeSigningAccountName: '',
    certificateProfileName: '',
    publisherName: '',
  };
}

interface InstallerUpdaterModalProps {
  isOpen: boolean;
  onClose: () => void;
  appVersion: string;
  updateFeedUrl: string;
  onChangeUpdateFeedUrl: (url: string) => void;
  updateStatus: UpdateStatusPayload;
  onCheckForUpdates: () => void;
  onDownloadAvailableUpdate?: () => void;
  onInstallUpdate: () => void;
  onInstallFromFile?: () => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onLogSystemEvent: (title: string, details: string) => void;
}

export const InstallerUpdaterModal: React.FC<InstallerUpdaterModalProps> = ({
  isOpen,
  onClose,
  appVersion,
  updateFeedUrl,
  onChangeUpdateFeedUrl,
  updateStatus,
  onCheckForUpdates,
  onDownloadAvailableUpdate,
  onInstallUpdate,
  onInstallFromFile,
  canInstallPwa,
  onInstallPwa,
  onLogSystemEvent,
}) => {
  const [feedDraft, setFeedDraft] = useState(updateFeedUrl);
  const [isDownloadingKit, setIsDownloadingKit] = useState(false);
  const [isSigningOpen, setIsSigningOpen] = useState(true);
  const [signingConfig, setSigningConfig] = useState<TrustedSigningPublicConfig>(
    loadTrustedSigningConfig
  );

  const { dialogRef, backdropProps } = useBackdropClose(isOpen, onClose);

  useEffect(() => {
    setFeedDraft(updateFeedUrl);
  }, [updateFeedUrl]);

  const updateSigningField = (field: keyof TrustedSigningPublicConfig, value: string) => {
    setSigningConfig((prev) => {
      const next = { ...prev, [field]: value };
      try {
        localStorage.setItem(TRUSTED_SIGNING_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  if (!isOpen) return null;

  const isElectronDesktop = Boolean(window.desktopAPI?.isDesktop);

  const trimmedFeedDraft = feedDraft.trim();
  const isFeedUsable = isUsableUpdateFeedUrl(trimmedFeedDraft);
  const isAiStudioPreviewFeed = trimmedFeedDraft.includes('.run.app');

  const handleDownloadKit = async () => {
    setIsDownloadingKit(true);
    try {
      const urlToBake = trimmedFeedDraft || updateFeedUrl.trim();
      if (urlToBake && urlToBake !== updateFeedUrl) {
        onChangeUpdateFeedUrl(urlToBake);
      }
      await downloadDesktopInstallerKit(urlToBake, appVersion, signingConfig);
      onLogSystemEvent(
        'Завантажено пакет інсталятора ПК',
        `CombatSortieCenter-InstallerKit-v${appVersion}.zip (NSIS .exe + electron-updater + скрипт підпису коду${
          urlToBake ? ` · URL: ${urlToBake}` : ''
        })`
      );
    } finally {
      setIsDownloadingKit(false);
    }
  };

  return (
    <div
      {...backdropProps}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="installer-modal-title"
    >
      <div
        ref={dialogRef}
        className="tactical-slate-panel rounded-md w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
          <div className="flex items-center gap-2">
            <PackageCheck className="w-5 h-5 text-[#90B77D]" />
            <h3
              id="installer-modal-title"
              className="text-base font-semibold text-[#E8EFE4] tracking-wide uppercase"
            >
              Встановлення на ПК та автоматичне оновлення
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {/* Runtime & Auto-Update Status */}
          <div className="bg-[#1A2128] border border-[#303D4A] rounded p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[#8E9FAD]">Поточне середовище та версія</div>
                <div className="text-sm font-semibold text-[#E8EFE4] mt-0.5 flex items-center gap-2">
                  <span>
                    {isElectronDesktop
                      ? 'Нативний ПК-клієнт (Electron + electron-updater)'
                      : 'Веб-клієнт / Десктопний додаток'}
                  </span>
                  <span className="font-mono-tabular text-[#8AD894]">v{appVersion}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCheckForUpdates}
                  disabled={updateStatus.state === 'checking'}
                  className="px-3 py-1.5 rounded bg-[#27333F] hover:bg-[#334252] border border-[#44586C] text-xs font-medium text-[#E0EBF5] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      updateStatus.state === 'checking' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>Перевірити оновлення</span>
                </button>

                {updateStatus.state === 'available' &&
                  isElectronDesktop &&
                  onDownloadAvailableUpdate && (
                    <button
                      type="button"
                      onClick={onDownloadAvailableUpdate}
                      className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Завантажити оновлення</span>
                    </button>
                  )}

                {updateStatus.state === 'downloaded' && isElectronDesktop && (
                  <button
                    type="button"
                    onClick={onInstallUpdate}
                    className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Перезапустити та оновити</span>
                  </button>
                )}

                {isElectronDesktop && onInstallFromFile && (
                  <button
                    type="button"
                    onClick={onInstallFromFile}
                    title="Встановити оновлення з локального файлу CombatSortieCenter-Setup-*.exe"
                    className="px-3 py-1.5 rounded bg-[#243429] hover:bg-[#2E4234] border border-[#496B52] text-xs font-medium text-[#D6F2DB] flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Оновити з файлу (.exe)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="p-2.5 rounded bg-[#141A20] border border-[#2A3540] space-y-2 max-h-40 overflow-y-auto">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[#C8D4E0] break-words leading-relaxed">{updateStatus.message}</span>
                {typeof updateStatus.percent === 'number' &&
                  updateStatus.state === 'downloading' && (
                    <span className="font-mono-tabular text-[#8AD894] font-semibold shrink-0">
                      {updateStatus.percent}%
                    </span>
                  )}
              </div>
              {updateStatus.releaseNotes && (
                <pre className="text-[11px] text-[#9EB2C4] whitespace-pre-wrap font-sans border-t border-[#24303B] pt-2 leading-relaxed">
                  {updateStatus.releaseNotes}
                </pre>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-[#9AAAB9] block">
                URL сервера автооновлень (прошивається в інсталятор і шукає{' '}
                <code className="font-mono-tabular">latest.yml</code>)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={feedDraft}
                  onChange={(e) => setFeedDraft(e.target.value)}
                  placeholder="https://github.com/ВАШ_АКАУНТ/РЕПОЗИТОРІЙ/releases/latest/download/"
                  className="tactical-input rounded px-2.5 py-1.5 text-xs font-mono-tabular w-full"
                />
                <button
                  type="button"
                  onClick={() => onChangeUpdateFeedUrl(feedDraft.trim())}
                  className="px-3 py-1.5 rounded bg-[#293542] hover:bg-[#354454] border border-[#45586C] text-xs font-medium text-[#DFEAF5] whitespace-nowrap cursor-pointer"
                >
                  Зберегти URL
                </button>
              </div>
              {!isFeedUsable ? (
                <div className="text-[11px] text-[#E5B85C]">
                  Вкажіть публічний URL GitHub Releases (формату{' '}
                  <code className="font-mono-tabular">
                    https://github.com/акаунт/репозиторій/releases/latest/download/
                  </code>
                  ), щоб він автоматично прошився у зібраний{' '}
                  <code className="font-mono-tabular">.exe</code>.
                </div>
              ) : isAiStudioPreviewFeed ? (
                <div className="text-[11px] text-[#E5B85C]">
                  Приватний URL AI Studio не підтримує автооновлення на інших ПК. Для релізів
                  вкажіть публічний URL GitHub Releases перед завантаженням пакета збірки.
                </div>
              ) : (
                <div className="text-[11px] text-[#8CC892]">
                  Цей URL буде прошито у <code className="font-mono-tabular">app-update.yml</code>{' '}
                  та налаштування за замовчуванням всередині{' '}
                  <code className="font-mono-tabular">CombatSortieCenter-Setup-{appVersion}.exe</code>.
                </div>
              )}
            </div>
          </div>

          {/* Windows Installer Builder Kit */}
          <div className="bg-[#1A2128] border border-[#303D4A] rounded p-3.5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 max-w-xl">
                <div className="text-sm font-semibold text-[#E8EFE4]">
                  Файл встановлення Windows (.exe NSIS) з підтримкою автооновлення
                </div>
                <p className="text-[#9AA9B8] leading-relaxed">
                  Повний автономний архів: містить вихідний код програми (
                  <code className="text-[#DCE6D5]">src/</code>,{' '}
                  <code className="text-[#DCE6D5]">index.html</code>,{' '}
                  <code className="text-[#DCE6D5]">package.json</code>,{' '}
                  <code className="text-[#DCE6D5]">vite.config.ts</code>), файли{' '}
                  <code className="text-[#DCE6D5]">electron/</code>, українську локалізацію{' '}
                  <code className="text-[#DCE6D5]">build/installer.nsh</code>, конфігурацію{' '}
                  <code className="text-[#DCE6D5]">electron-builder.yml</code> (NSIS +{' '}
                  <code className="text-[#DCE6D5]">electron-updater</code>) та скрипт{' '}
                  <code className="text-[#DCE6D5]">build-installer.bat</code> для збірки{' '}
                  <code className="text-[#9AD89F]">CombatSortieCenter-Setup-{appVersion}.exe</code>.
                </p>
              </div>

              <div className="flex flex-col gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadKit}
                  disabled={isDownloadingKit}
                  className="tactical-btn-olive px-3.5 py-2 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isDownloadingKit
                      ? 'Формування архіву...'
                      : 'Завантажити інсталяційний пакет (.zip)'}
                  </span>
                </button>

                {canInstallPwa && (
                  <button
                    type="button"
                    onClick={onInstallPwa}
                    className="px-3.5 py-2 rounded bg-[#25313D] hover:bg-[#314150] border border-[#44586C] text-xs font-medium text-[#E0EBF5] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Laptop className="w-4 h-4" />
                    <span>Встановити на ПК зараз (PWA)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="bg-[#13181D] border border-[#28333D] rounded p-3 font-mono-tabular text-[11px] text-[#AEBFD0] space-y-1">
              <div># Команда збірки інсталятора на Windows:</div>
              <div>1. Розпакуйте архів повністю у нову порожню папку (напр. C:\CombatSortieCenter)</div>
              <div>2. Запустіть build-installer.bat (потрібен Node.js 20+)</div>
              <div>
                3. Готові файли: release/CombatSortieCenter-Setup-{appVersion}.exe та .zip (портативний)
              </div>
              <div>4. Файл автооновлення: release/latest.yml</div>
            </div>
          </div>

          {/* Code Signing Configuration & CI Workflow */}
          <div className="bg-[#18221D] border border-[#345441] rounded p-3.5 space-y-3">
            <button
              type="button"
              onClick={() => setIsSigningOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 text-[#9EE2A8] font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  Цифровий підпис коду (.exe) — зняття блокування Smart App Control та ESET
                </span>
              </div>
              {isSigningOpen ? (
                <ChevronUp className="w-4 h-4 text-[#8FB997] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#8FB997] shrink-0" />
              )}
            </button>

            {isSigningOpen && (
              <div className="space-y-3 pt-1">
                <p className="text-[#C1D5C6] leading-relaxed">
                  Пакет збірки містить скрипт{' '}
                  <code className="text-[#E6F4EA]">scripts/build-win-signed.cjs</code>, шаблон{' '}
                  <code className="text-[#E6F4EA]">.env.signing.example</code> та готовий
                  workflow{' '}
                  <code className="text-[#E6F4EA]">.github/workflows/release-win.yml</code>.
                  Підтримуються як <strong>Microsoft Trusted Signing (Azure)</strong>, так і
                  файлові <strong>OV/EV сертифікати (.pfx / .p12)</strong>. Якщо параметри
                  підпису не задано — збірка проходить у звичайному режимі.
                </p>

                <div className="bg-[#121A16] border border-[#2B4335] rounded p-3 space-y-2.5">
                  <div className="text-[11px] font-semibold text-[#AEE8B7]">
                    Публічні параметри Microsoft Trusted Signing (опційно — підставляться у{' '}
                    <code>.env.signing.example</code>)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] text-[#92B09B] block mb-1">
                        Endpoint (регіон Azure)
                      </label>
                      <input
                        type="text"
                        value={signingConfig.endpoint || ''}
                        onChange={(e) => updateSigningField('endpoint', e.target.value)}
                        placeholder="https://weu.codesigning.azure.net/"
                        className="tactical-input rounded px-2.5 py-1.5 text-xs font-mono-tabular w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#92B09B] block mb-1">
                        Account Name (Trusted Signing)
                      </label>
                      <input
                        type="text"
                        value={signingConfig.codeSigningAccountName || ''}
                        onChange={(e) =>
                          updateSigningField('codeSigningAccountName', e.target.value)
                        }
                        placeholder="my-signing-account"
                        className="tactical-input rounded px-2.5 py-1.5 text-xs font-mono-tabular w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#92B09B] block mb-1">
                        Certificate Profile Name
                      </label>
                      <input
                        type="text"
                        value={signingConfig.certificateProfileName || ''}
                        onChange={(e) =>
                          updateSigningField('certificateProfileName', e.target.value)
                        }
                        placeholder="PublicTrustProfile"
                        className="tactical-input rounded px-2.5 py-1.5 text-xs font-mono-tabular w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#92B09B] block mb-1">
                        Publisher Name (назва видавця)
                      </label>
                      <input
                        type="text"
                        value={signingConfig.publisherName || ''}
                        onChange={(e) => updateSigningField('publisherName', e.target.value)}
                        placeholder="CN=..., O=..., C=UA"
                        className="tactical-input rounded px-2.5 py-1.5 text-xs font-mono-tabular w-full"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-[#8FA897]">
                    Секрети (<code>AZURE_CLIENT_SECRET</code>, <code>CSC_LINK</code>, пароль від{' '}
                    <code>.pfx</code>) у браузер не вводяться — вказуйте їх лише локально у
                    файлі <code>.env.signing</code> або у <strong>GitHub Secrets</strong>.
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                  <div className="bg-[#13191D] border border-[#28353F] rounded p-2.5 space-y-1">
                    <div className="font-semibold text-[#D6E6F4]">
                      1. Локальний підпис через <code>.env.signing</code>
                    </div>
                    <p className="text-[#A8B8C7] leading-relaxed">
                      Скопіюйте <code>.env.signing.example</code> у <code>.env.signing</code>,
                      впишіть дані Azure (<code>AZURE_TENANT_ID</code>,{' '}
                      <code>AZURE_CLIENT_ID</code>, <code>AZURE_CLIENT_SECRET</code>) або{' '}
                      <code>CSC_LINK</code> + <code>CSC_KEY_PASSWORD</code> для <code>.pfx</code>{' '}
                      і запустіть <code>build-installer.bat</code>.
                    </p>
                  </div>
                  <div className="bg-[#13191D] border border-[#28353F] rounded p-2.5 space-y-1">
                    <div className="font-semibold text-[#D6E6F4]">
                      2. Автоматично через GitHub Actions
                    </div>
                    <p className="text-[#A8B8C7] leading-relaxed">
                      Додайте секрети в GitHub (<em>Settings → Secrets and variables → Actions</em>
                      ) та створіть тег <code>v{appVersion}</code> — workflow{' '}
                      <code>release-win.yml</code> сам збере, підпише <code>Setup.exe</code> і
                      опублікує реліз із <code>latest.yml</code>.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Smart App Control / ESET Antivirus Guidance */}
          <div className="bg-[#1F1D17] border border-[#615230] rounded p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-[#F3D283] font-semibold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Тимчасовий обхід блокування (поки збірка без підпису)</span>
            </div>
            <p className="text-[#D4CBB4] leading-relaxed">
              Непідписані <code>.exe</code> блокуються <strong>Windows Smart App Control</strong>{' '}
              (як невідомий видавець) і можуть викликати хибні спрацювання{' '}
              <strong>ESET LiveGrid</strong>. Постійне рішення — цифровий підпис вище.
            </p>
            <ul className="list-disc pl-4 space-y-1 text-[#C6C0AE] leading-relaxed">
              <li>
                Для Windows Smart App Control або швидкої роботи без інсталятора використайте{' '}
                <strong>веб-версію (PWA)</strong> безпосередньо через Chrome/Edge або
                портативний архів <code>CombatSortieCenter-Setup-{appVersion}.zip</code>.
              </li>
              <li>
                У ESET відкрийте <strong>Інструменти → Карантин</strong>, натисніть правою кнопкою на
                заблокованому файлі та оберіть <strong>«Відновити та виключити з виявлення»</strong>.
              </li>
              <li>
                Або додайте папку програми (<code>%LOCALAPPDATA%\Programs\Координаційний центр супроводу бою</code>)
                у <strong>Налаштування (F5) → Модуль виявлення → Виключення</strong>.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
