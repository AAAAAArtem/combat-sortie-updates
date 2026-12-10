import React, { useState } from 'react';
import {
  AlertTriangle,
  DownloadCloud,
  ExternalLink,
  FilePlus2,
  LogOut,
  RefreshCw,
  Sheet,
  UploadCloud,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { GoogleSheetFile } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';
import { useBackdropClose } from '../utils/modalBackdrop';

interface GoogleSheetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  hasToken: boolean;
  isLoggingIn: boolean;
  spreadsheets: GoogleSheetFile[];
  selectedSpreadsheetId: string | null;
  selectedSpreadsheetName: string | null;
  sheetTabs: string[];
  selectedTab: string;
  autoSyncEnabled: boolean;
  isBusy: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
  unsyncedCount: number;
  totalSortiesCount: number;
  onGoogleLogin: () => void;
  onGoogleLogout: () => void;
  onRefreshFiles: () => void;
  onSelectSpreadsheet: (file: GoogleSheetFile) => void;
  onSelectTab: (tab: string) => void;
  onCreateSpreadsheet: (title: string) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onAppendUnsynced: () => void;
  onOverwriteAll: () => void;
  onPullFromSheet: () => void;
}

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  isOpen,
  onClose,
  user,
  hasToken,
  isLoggingIn,
  spreadsheets,
  selectedSpreadsheetId,
  selectedSpreadsheetName,
  sheetTabs,
  selectedTab,
  autoSyncEnabled,
  isBusy,
  statusMessage,
  errorMessage,
  unsyncedCount,
  totalSortiesCount,
  onGoogleLogin,
  onGoogleLogout,
  onRefreshFiles,
  onSelectSpreadsheet,
  onSelectTab,
  onCreateSpreadsheet,
  onToggleAutoSync,
  onAppendUnsynced,
  onOverwriteAll,
  onPullFromSheet,
}) => {
  const [newSheetTitle, setNewSheetTitle] = useState(
    `Облік бойових вильотів (${new Date().toISOString().slice(0, 10)})`
  );
  const [confirmAction, setConfirmAction] = useState<'append' | 'overwrite' | null>(null);
  const { dialogRef, backdropProps } = useBackdropClose(isOpen, onClose);

  if (!isOpen) return null;

  const selectedFileObj = spreadsheets.find((f) => f.id === selectedSpreadsheetId);

  return (
    <div
      {...backdropProps}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-modal-title"
    >
      <div
        ref={dialogRef}
        className="tactical-slate-panel rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
          <div className="flex items-center gap-2">
            <Sheet className="w-5 h-5 text-[#7DD488]" />
            <h3
              id="google-modal-title"
              className="text-base font-semibold text-[#E8EFE4] tracking-wide uppercase"
            >
              Google Таблиці та Google Drive — Онлайн-заповнення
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

        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {/* Authentication Card */}
          <div className="bg-[#1A2128] border border-[#303D4A] rounded p-3.5 flex flex-wrap items-center justify-between gap-3">
            {hasToken && user ? (
              <>
                <div>
                  <div className="text-xs text-[#8DA0B2]">Підключений акаунт Google</div>
                  <div className="text-sm font-semibold text-[#E8EFE4]">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-xs text-[#67C778]">{user.email} · Доступ активний</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRefreshFiles}
                    disabled={isBusy}
                    className="px-3 py-1.5 rounded bg-[#27333F] hover:bg-[#324150] border border-[#445769] text-xs font-medium text-[#E0EBF5] flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                    <span>Оновити список Drive</span>
                  </button>
                  <button
                    type="button"
                    onClick={onGoogleLogout}
                    className="px-3 py-1.5 rounded bg-[#362326] hover:bg-[#492C30] border border-[#6E3E43] text-xs font-medium text-[#F5C1C1] flex items-center gap-1.5 cursor-pointer"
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
                    Потрібна авторизація Google Workspace
                  </div>
                  <p className="text-xs text-[#9AA9B8] mt-0.5">
                    Увійдіть в обліковий запис Google, щоб обрати існуючу таблицю на Google Drive,
                    створити нову та автоматично записувати вильоти онлайн.
                  </p>
                </div>
                <GoogleSignInButton
                  onClick={onGoogleLogin}
                  disabled={isLoggingIn}
                  label={isLoggingIn ? 'Підключення...' : 'Підключити Google Таблиці'}
                />
              </>
            )}
          </div>

          {errorMessage && (
            <div className="p-3 rounded bg-[#3B2123] border border-[#7D3A3E] text-xs text-[#F5B4B4]">
              {errorMessage}
            </div>
          )}

          {statusMessage && (
            <div className="p-3 rounded bg-[#1E3325] border border-[#3E6E4A] text-xs text-[#BDECC6]">
              {statusMessage}
            </div>
          )}

          {hasToken && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Drive Spreadsheet Picker + Create New */}
              <div className="lg:col-span-6 space-y-3">
                <div className="bg-[#1A2128] border border-[#303D4A] rounded p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-[#DCE5ED] uppercase">
                    Створити нову Google Таблицю
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newSheetTitle}
                      onChange={(e) => setNewSheetTitle(e.target.value)}
                      placeholder="Назва нової таблиці..."
                      className="tactical-input rounded px-2.5 py-1.5 text-xs w-full"
                    />
                    <button
                      type="button"
                      onClick={() => onCreateSpreadsheet(newSheetTitle)}
                      disabled={isBusy || !newSheetTitle.trim()}
                      className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>Створити</span>
                    </button>
                  </div>
                </div>

                <div className="bg-[#1A2128] border border-[#303D4A] rounded overflow-hidden">
                  <div className="px-3 py-2 border-b border-[#2B3744] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#DCE5ED] uppercase">
                      Таблиці на Google Drive ({spreadsheets.length})
                    </span>
                  </div>
                  <div className="max-h-60 overflow-y-auto divide-y divide-[#25303B]">
                    {spreadsheets.length === 0 ? (
                      <div className="p-4 text-xs text-[#8D9DAB] text-center">
                        Таблиць не знайдено або список ще не завантажено.
                      </div>
                    ) : (
                      spreadsheets.map((file) => {
                        const isSelected = file.id === selectedSpreadsheetId;
                        return (
                          <button
                            key={file.id}
                            type="button"
                            onClick={() => onSelectSpreadsheet(file)}
                            className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#364430] text-[#F1F6EC]'
                                : 'hover:bg-[#222C36] text-[#CBD7E3]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{file.name}</div>
                              {file.modifiedTime && (
                                <div className="text-[11px] text-[#8B9CAB] font-mono-tabular">
                                  Змінено: {new Date(file.modifiedTime).toLocaleString('uk-UA')}
                                </div>
                              )}
                            </div>
                            <span className="text-[11px] font-semibold shrink-0">
                              {isSelected ? 'Обрано' : 'Вибрати'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Sync Actions & Sheet Tab Configuration */}
              <div className="lg:col-span-6 space-y-3">
                <div className="bg-[#1A2128] border border-[#303D4A] rounded p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#8D9EAC]">Активна таблиця</div>
                      <div className="text-sm font-semibold text-[#E8EFE4]">
                        {selectedSpreadsheetName || 'Не обрано жодної таблиці'}
                      </div>
                    </div>
                    {selectedFileObj?.webViewLink && (
                      <a
                        href={selectedFileObj.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-[#8EC2EE] hover:underline flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>Відкрити</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  {sheetTabs.length > 0 && (
                    <div className="space-y-1">
                      <label className="text-xs text-[#9AAAB9] block">
                        Аркуш у таблиці (вкладка)
                      </label>
                      <select
                        value={selectedTab}
                        onChange={(e) => onSelectTab(e.target.value)}
                        className="tactical-input rounded px-2.5 py-1.5 text-xs w-full cursor-pointer"
                      >
                        {sheetTabs.map((tab) => (
                          <option key={tab} value={tab}>
                            {tab}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                    <span className="text-xs text-[#D5E0EA]">
                      Автоматичне онлайн-заповнення при фіксації нового вильоту
                    </span>
                    <input
                      type="checkbox"
                      checked={autoSyncEnabled}
                      onChange={(e) => onToggleAutoSync(e.target.checked)}
                      className="w-4 h-4 accent-[#6A7F4D] cursor-pointer"
                    />
                  </label>

                  <div className="pt-2 border-t border-[#2B3744] space-y-2">
                    <button
                      type="button"
                      onClick={() => setConfirmAction('append')}
                      disabled={!selectedSpreadsheetId || !selectedTab || isBusy || unsyncedCount === 0}
                      className="tactical-btn-olive w-full py-2 px-3 rounded text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4" />
                      <span>Дописати нові вильоти онлайн ({unsyncedCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={onPullFromSheet}
                      disabled={!selectedSpreadsheetId || !selectedTab || isBusy}
                      className="w-full py-2 px-3 rounded bg-[#25313D] hover:bg-[#314150] border border-[#44586C] text-xs font-medium text-[#E0EBF5] flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <DownloadCloud className="w-4 h-4" />
                      <span>Завантажити рядки з Google Таблиці</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmAction('overwrite')}
                      disabled={!selectedSpreadsheetId || !selectedTab || isBusy || totalSortiesCount === 0}
                      className="w-full py-2 px-3 rounded bg-[#3A2426] hover:bg-[#4D2E31] border border-[#734145] text-xs font-medium text-[#F5C2C2] flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      <span>Перезаписати аркуш усім реєстром ({totalSortiesCount})</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Mandatory Explicit Confirmation Dialog for Mutating/Overwriting Google Sheets Data */}
          {confirmAction && (
            <div className="p-3.5 rounded bg-[#2A2218] border border-[#9E793E] space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#E5B454] shrink-0 mt-0.5" />
                <div className="text-xs text-[#F5E6CC]">
                  {confirmAction === 'overwrite' ? (
                    <>
                      <div className="font-semibold text-sm mb-1">
                        Підтвердити повний перезапис Google Таблиці?
                      </div>
                      Ця дія очистить поточні дані на аркуші{' '}
                      <span className="font-semibold">«{selectedTab}»</span> у таблиці{' '}
                      <span className="font-semibold">«{selectedSpreadsheetName}»</span> та запише{' '}
                      {totalSortiesCount} рядків з локального реєстру.
                    </>
                  ) : (
                    <>
                      <div className="font-semibold text-sm mb-1">
                        Підтвердити додавання записів у Google Таблицю?
                      </div>
                      У таблицю <span className="font-semibold">«{selectedSpreadsheetName}»</span>{' '}
                      (аркуш <span className="font-semibold">«{selectedTab}»</span>) буде додано{' '}
                      {unsyncedCount} нових рядків із зафіксованим часом занесення.
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-3 py-1.5 rounded bg-[#27313B] text-xs text-[#D5E0EA] cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const action = confirmAction;
                    setConfirmAction(null);
                    if (action === 'overwrite') onOverwriteAll();
                    else onAppendUnsynced();
                  }}
                  className="tactical-btn-olive px-3 py-1.5 rounded text-xs font-semibold cursor-pointer"
                >
                  Підтвердити запис
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
