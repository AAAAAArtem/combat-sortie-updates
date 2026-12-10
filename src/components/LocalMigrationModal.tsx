import React, { useState } from 'react';
import { CheckCircle2, UploadCloud, X } from 'lucide-react';
import { LocalMigrationSnapshot } from '../types';
import { formatFirestoreErrorForUser } from '../services/firestoreService';
import { useBackdropClose } from '../utils/modalBackdrop';

interface LocalMigrationModalProps {
  isOpen: boolean;
  workspaceName: string;
  workspaceHasExistingSorties: boolean;
  snapshot: LocalMigrationSnapshot | null;
  newSortiesCount: number;
  newEventsCount: number;
  onConfirm: (
    includeMissionAndDictionaries: boolean,
    onProgress: (done: number, total: number) => void
  ) => Promise<{ importedSorties: number; importedEvents: number }>;
  onSkip: () => void;
}

export const LocalMigrationModal: React.FC<LocalMigrationModalProps> = ({
  isOpen,
  workspaceName,
  workspaceHasExistingSorties,
  snapshot,
  newSortiesCount,
  newEventsCount,
  onConfirm,
  onSkip,
}) => {
  const [includeMeta, setIncludeMeta] = useState(!workspaceHasExistingSorties);
  const [isMigrating, setIsMigrating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ importedSorties: number; importedEvents: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (isMigrating) return;
    onSkip();
  };

  const { dialogRef, backdropProps } = useBackdropClose(isOpen, handleClose);

  if (!isOpen || !snapshot) return null;

  const handleStart = async () => {
    setIsMigrating(true);
    setError(null);
    setProgress({ done: 0, total: Math.max(1, newSortiesCount + newEventsCount) });
    try {
      const res = await onConfirm(includeMeta, (done, total) => setProgress({ done, total }));
      setResult(res);
    } catch (err) {
      setError(formatFirestoreErrorForUser(err));
    } finally {
      setIsMigrating(false);
    }
  };

  const percent =
    progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <div
      {...backdropProps}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-modal-title"
    >
      <div
        ref={dialogRef}
        className="tactical-slate-panel rounded-md w-full max-w-lg overflow-hidden shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
          <div className="flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-[#90B77D]" />
            <h3
              id="migration-modal-title"
              className="text-sm font-semibold text-[#E8EFE4] uppercase tracking-wide"
            >
              Перенесення локальних даних у Firestore
            </h3>
          </div>
          {!isMigrating && (
            <button
              type="button"
              onClick={handleClose}
              aria-label="Закрити"
              className="p-1 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3.5">
          {result ? (
            <div className="bg-[#1E3122] border border-[#4D7854] rounded p-3.5 space-y-1.5 text-[#CBE8CE]">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4 text-[#7CD689]" />
                <span>Міграцію завершено</span>
              </div>
              <p>
                До простору <strong>{workspaceName}</strong> перенесено{' '}
                <span className="font-mono-tabular font-semibold">{result.importedSorties}</span>{' '}
                вильотів та{' '}
                <span className="font-mono-tabular font-semibold">{result.importedEvents}</span>{' '}
                подій. Локальна копія залишилася на ПК як резерв.
              </p>
            </div>
          ) : (
            <>
              <p className="text-[#CBD8E4] leading-relaxed">
                На цьому комп’ютері знайдено збережені локальні дані. Бажаєте разово перенести їх у
                підрозділ <strong className="text-[#EEF4EC]">{workspaceName}</strong>? Дублікати за
                ID автоматично пропускаються.
              </p>

              <div className="grid grid-cols-2 gap-2 bg-[#161D24] border border-[#2C3743] rounded p-3 font-mono-tabular">
                <div>
                  <div className="text-[10px] text-[#8598AA] uppercase font-sans">
                    Нових вильотів
                  </div>
                  <div className="text-base font-semibold text-[#E8EFE4]">{newSortiesCount}</div>
                  <div className="text-[10px] text-[#6F8294] font-sans">
                    усього локально: {snapshot.sorties.length}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8598AA] uppercase font-sans">Нових подій</div>
                  <div className="text-base font-semibold text-[#E8EFE4]">{newEventsCount}</div>
                  <div className="text-[10px] text-[#6F8294] font-sans">
                    усього локально: {snapshot.events.length}
                  </div>
                </div>
              </div>

              <label className="flex items-start gap-2 text-[#CBD8E4] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeMeta}
                  disabled={isMigrating}
                  onChange={(e) => setIncludeMeta(e.target.checked)}
                  className="mt-0.5 accent-[#6E8B55]"
                />
                <span>
                  Також перенести поточну місію (
                  <span className="font-mono-tabular">{snapshot.mission.id}</span>) та довідники
                  (бригади: {snapshot.brigades.length}, БК: {snapshot.munitions.length})
                </span>
              </label>

              {isMigrating && progress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9EB2C5] font-mono-tabular">
                    <span>Запис у Firestore…</span>
                    <span>
                      {progress.done}/{progress.total} ({percent}%)
                    </span>
                  </div>
                  <div className="h-2 bg-[#141A20] rounded overflow-hidden border border-[#2C3743]">
                    <div
                      className="h-full bg-[#7C9B5D] transition-all"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              )}

              {error && (
                <div className="bg-[#341E20] border border-[#7E3C40] rounded px-3 py-2 text-[#F5B4B4]">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[#2E3A46] bg-[#182027] flex items-center justify-end gap-2">
          {result ? (
            <button
              type="button"
              onClick={onSkip}
              className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer"
            >
              Готово
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isMigrating}
                onClick={onSkip}
                className="px-3 py-1.5 rounded bg-[#25303A] hover:bg-[#2F3C48] border border-[#3B4A58] text-[#C8D6E3] cursor-pointer disabled:opacity-40"
              >
                Пропустити
              </button>
              <button
                type="button"
                disabled={isMigrating || (newSortiesCount === 0 && newEventsCount === 0 && !includeMeta)}
                onClick={handleStart}
                className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {isMigrating ? 'Перенесення…' : 'Перенести в підрозділ'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
