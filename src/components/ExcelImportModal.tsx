import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  downloadExcelImportTemplate,
  ParsedExcelPreview,
  parseExcelFile,
} from '../services/excelService';
import { MissionConfig, SortieRecord } from '../types';
import { useBackdropClose } from '../utils/modalBackdrop';

interface ExcelImportModalProps {
  isOpen: boolean;
  mission: MissionConfig;
  onClose: () => void;
  onConfirmImport: (records: SortieRecord[], fileName: string) => void;
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  isOpen,
  mission,
  onClose,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ParsedExcelPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const { dialogRef, backdropProps } = useBackdropClose(isOpen, onClose);

  if (!isOpen) return null;

  const handleFile = async (file: File, sheetName?: string) => {
    setIsParsing(true);
    setError(null);
    try {
      const parsed = await parseExcelFile(file, sheetName, mission);
      setSelectedFile(file);
      setPreview(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося прочитати Excel-файл.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleSheetChange = async (sheetName: string) => {
    if (!selectedFile) return;
    await handleFile(selectedFile, sheetName);
  };

  const handleImport = () => {
    if (!preview || preview.mappedSorties.length === 0) return;
    onConfirmImport(preview.mappedSorties, preview.fileName);
    setSelectedFile(null);
    setPreview(null);
    onClose();
  };

  return (
    <div
      {...backdropProps}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-modal-title"
    >
      <div
        ref={dialogRef}
        className="tactical-slate-panel rounded-md w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#323E4B]">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#90B77D]" />
            <h3
              id="excel-modal-title"
              className="text-base font-semibold text-[#E8EFE4] tracking-wide uppercase"
            >
              Імпорт даних із Excel (.xlsx, .xls, .csv)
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
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#1A2128] border border-[#2F3B47] rounded p-3">
            <div className="text-xs text-[#AEBECA]">
              Підтримуються колонки: <span className="text-[#E2EAE0]">ID місії, Назва місії, Координати (MGRS), В смузі, Бригада, Екіпаж / Пілот, Засіб ураження, Відправлено, Відпрацьовано, Уражень, Не влучання, Результат, Час події</span>. Порожні координати заповнюються поточною місією ({mission.coordinates}).
            </div>
            <button
              type="button"
              onClick={() => downloadExcelImportTemplate(mission)}
              className="px-3 py-1.5 rounded bg-[#27333F] hover:bg-[#324150] border border-[#45586B] text-xs font-medium text-[#E0EBF5] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Завантажити шаблон .xlsx</span>
            </button>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) handleFile(file);
            }}
            className="border border-dashed border-[#4A5B6B] bg-[#181F26] rounded p-6 text-center space-y-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
            />
            <Upload className="w-7 h-7 text-[#92B080] mx-auto" />
            <div className="text-sm font-medium text-[#E2EAE0]">
              {selectedFile
                ? `Обрано файл: ${selectedFile.name}`
                : 'Перетягніть Excel-файл сюди або натисніть кнопку вибору'}
            </div>
            <div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isParsing}
                className="tactical-btn-olive px-4 py-1.5 rounded text-xs font-semibold cursor-pointer"
              >
                {isParsing ? 'Обробка...' : 'Обрати файл Excel'}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded bg-[#3B2123] border border-[#7D3A3E] text-xs text-[#F5B4B4]">
              {error}
            </div>
          )}

          {preview && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#C6D2DE]">
                  Розпізнано записів:{' '}
                  <span className="font-mono-tabular font-semibold text-[#8BE097]">
                    {preview.mappedSorties.length}
                  </span>
                </div>
                {preview.sheetNames.length > 1 && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[#9AA9B8]">Аркуш:</span>
                    <select
                      value={preview.selectedSheet}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="tactical-input rounded px-2 py-1 text-xs"
                    >
                      {preview.sheetNames.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="max-h-64 overflow-auto border border-[#303C48] rounded">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#1A2128] text-[#98A7B6] sticky top-0">
                    <tr>
                      <th className="py-2 px-2.5">ID місії</th>
                      <th className="py-2 px-2.5">Координати (MGRS)</th>
                      <th className="py-2 px-2.5">Час події</th>
                      <th className="py-2 px-2.5">Бригада</th>
                      <th className="py-2 px-2.5">Засіб ураження</th>
                      <th className="py-2 px-2.5 text-right">Відпр.</th>
                      <th className="py-2 px-2.5 text-right">Влучань</th>
                      <th className="py-2 px-2.5 text-right">Не влуч.</th>
                      <th className="py-2 px-2.5 text-right">Втрата</th>
                      <th className="py-2 px-2.5">Результат</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27323D]">
                    {preview.mappedSorties.slice(0, 50).map((row) => {
                      const loss = Math.max(
                        0,
                        (row.dispatchedSorties || 0) -
                          (row.completedHits || 0) -
                          (row.missedHits || 0)
                      );
                      return (
                        <tr key={row.id} className="hover:bg-[#212A33]">
                          <td className="py-1.5 px-2.5 font-mono-tabular text-[#A9DF8A]">
                            {row.missionId || mission.id}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono-tabular text-[#B6D8EA]">
                            {row.sector || mission.coordinates}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono-tabular text-[#D8E5CF]">
                            {row.entryTimeFormatted}
                          </td>
                          <td className="py-1.5 px-2.5 font-medium">{row.brigade}</td>
                          <td className="py-1.5 px-2.5">{row.munition}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono-tabular">
                            {row.dispatchedSorties}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono-tabular text-[#84D68E]">
                            {row.completedHits}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono-tabular text-[#E2B46D]">
                            {row.missedHits || 0}
                          </td>
                          <td
                            className={`py-1.5 px-2.5 text-right font-mono-tabular ${
                              loss > 0 ? 'text-[#E88B8B]' : 'text-[#8FA1B2]'
                            }`}
                          >
                            {loss}
                          </td>
                          <td className="py-1.5 px-2.5">{row.outcome}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-[#323E4B] flex items-center justify-end gap-2 bg-[#1A2128]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[#27313B] hover:bg-[#323E4B] text-xs font-medium text-[#D1DCE6] cursor-pointer"
          >
            Скасувати
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!preview || preview.mappedSorties.length === 0}
            className="tactical-btn-olive px-4 py-1.5 rounded text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            Імпортувати ({preview?.mappedSorties.length || 0})
          </button>
        </div>
      </div>
    </div>
  );
};
