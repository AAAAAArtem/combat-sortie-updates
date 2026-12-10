import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  Check,
  Columns2,
  Columns3,
  Columns4,
  Crosshair,
  Eye,
  EyeOff,
  GripVertical,
  Info,
  Maximize2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  ChannelStatus,
  EventLogEntry,
  MissionConfig,
  SortieRecord,
} from '../types';
import { useBackdropClose } from '../utils/modalBackdrop';

export type StatCategory = 'all' | 'brigades' | 'center' | 'mission' | 'period';
type PeriodPreset = 'today' | '24h' | '7d' | '30d' | 'all' | 'custom';
type WidgetSpan = 'quarter' | 'third' | 'half' | 'full';

const SPAN_ORDER: WidgetSpan[] = ['quarter', 'third', 'half', 'full'];
const SPAN_LABELS: Record<WidgetSpan, string> = {
  quarter: '1/4',
  third: '1/3',
  half: '1/2',
  full: '1/1',
};
const SPAN_COL_CLASSES: Record<WidgetSpan, string> = {
  quarter: 'sm:col-span-6 lg:col-span-3',
  third: 'sm:col-span-6 lg:col-span-4',
  half: 'lg:col-span-6',
  full: 'lg:col-span-12',
};

function isValidSpan(v: unknown): v is WidgetSpan {
  return v === 'quarter' || v === 'third' || v === 'half' || v === 'full';
}

export type WidgetId =
  | 'kpi_overview'
  | 'brigade_funnel_bar'
  | 'brigade_accuracy_horizontal'
  | 'brigade_radar'
  | 'brigade_table'
  | 'center_loss_dynamics'
  | 'center_sector_load'
  | 'center_corrections_audit'
  | 'center_mission_tempo'
  | 'mission_conversion_funnel'
  | 'mission_munition_effectiveness'
  | 'mission_comparison'
  | 'period_timeline_area'
  | 'period_cumulative_line'
  | 'period_hourly_heatmap';

interface WidgetMeta {
  id: WidgetId;
  title: string;
  subtitle: string;
  category: Exclude<StatCategory, 'all'>;
  chartType: string;
  defaultSpan: WidgetSpan;
  defaultVisible: boolean;
}

interface WidgetLayoutItem {
  id: WidgetId;
  visible: boolean;
  span: WidgetSpan;
}

interface StatsScenario {
  id: string;
  name: string;
  updatedAt: string;
  layout: WidgetLayoutItem[];
  categoryFilter: StatCategory;
  periodPreset: PeriodPreset;
  customFrom?: string;
  customTo?: string;
  missionFilter: string;
  timelineGranularity: 'auto' | 'hour' | 'day';
}

const LAYOUT_STORAGE_KEY = 'csc_stats_layout_v1';
const SCENARIOS_STORAGE_KEY = 'csc_stats_scenarios_v1';

const CATEGORY_META: Array<{ id: StatCategory; label: string }> = [
  { id: 'all', label: 'Усі напрямки' },
  { id: 'brigades', label: 'Ефективність бригад' },
  { id: 'center', label: 'Координаційний центр' },
  { id: 'mission', label: 'По місії' },
  { id: 'period', label: 'За період' },
];

const CATEGORY_TITLES: Record<Exclude<StatCategory, 'all'>, string> = {
  brigades: 'Ефективність бригад',
  center: 'Координаційний центр',
  mission: 'Статистика по місії',
  period: 'Статистика за період',
};

const WIDGET_CATALOG: WidgetMeta[] = [
  {
    id: 'kpi_overview',
    title: 'Зведені бойові показники',
    subtitle: 'Ключові індекси відправок, точності, втрат та витрати БК',
    category: 'mission',
    chartType: 'KPI-стрічка',
    defaultSpan: 'full',
    defaultVisible: true,
  },
  {
    id: 'brigade_funnel_bar',
    title: 'Результативність бригад за етапами',
    subtitle: 'Порівняння: відправлено, влучання, не влучання та втрата',
    category: 'brigades',
    chartType: 'Групована стовпчикова',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'brigade_accuracy_horizontal',
    title: 'Рейтинг точності та втрат бригад (%)',
    subtitle: 'Відсоток влучань серед закритих вильотів і частка втрат',
    category: 'brigades',
    chartType: 'Горизонтальна стовпчикова',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'brigade_radar',
    title: 'Багатофакторний профіль бригад',
    subtitle: 'Топ-4 бригади за 5 критеріями · натисніть колір бригади для фокусу',
    category: 'brigades',
    chartType: 'Радарна діаграма',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'mission_conversion_funnel',
    title: 'Воронка ураження позиції',
    subtitle: 'Конверсія між етапами колективного ураження',
    category: 'mission',
    chartType: 'Воронка конверсії',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'mission_munition_effectiveness',
    title: 'Ефективність засобів ураження (БК)',
    subtitle: 'Влучання, промахи, відкриті вильоти та точність (%) по кожному типу',
    category: 'mission',
    chartType: 'Комбінована діаграма',
    defaultSpan: 'full',
    defaultVisible: true,
  },
  {
    id: 'period_timeline_area',
    title: 'Динаміка вильотів і уражень за період',
    subtitle: 'Хронологія відправок, влучань та промахів по годинах або днях',
    category: 'period',
    chartType: 'Площинний графік',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'period_cumulative_line',
    title: 'Вильоти та втрати по місіях',
    subtitle: 'Відношення загальної кількості відправлених вильотів до втрат по місіях',
    category: 'period',
    chartType: 'Комбінована діаграма',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'period_hourly_heatmap',
    title: 'Добова активність (00:00–23:00)',
    subtitle: 'Пікові години інтенсивності подій та бойових вильотів',
    category: 'period',
    chartType: 'Гістограма інтенсивності',
    defaultSpan: 'full',
    defaultVisible: true,
  },
  {
    id: 'center_loss_dynamics',
    title: 'Динаміка втрат у часі',
    subtitle: 'Кількість втрат та тренд частки втрат (%) по годинах або днях',
    category: 'center',
    chartType: 'Комбінована діаграма',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'center_sector_load',
    title: 'Навантаження за смугами («В смузі»)',
    subtitle: 'Відправлено, влучання та втрати за смугами відповідальності',
    category: 'center',
    chartType: 'Горизонтальна стовпчикова',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'center_corrections_audit',
    title: 'Аудит коригувань у базі даних',
    subtitle: 'Частка записів із поміткою коригування та розподіл за бригадами',
    category: 'center',
    chartType: 'Кільцева + таблиця',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'center_mission_tempo',
    title: 'Координація та темп місій',
    subtitle: 'Кількість задіяних бригад на місію та швидкість реакції до влучання',
    category: 'center',
    chartType: 'Стовпчикова + індикатори',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'mission_comparison',
    title: 'Місії та підсумкові результати',
    subtitle: 'Зіставлення місій і розподіл статусів унікальних місій',
    category: 'mission',
    chartType: 'Стовпчикова + кільцева',
    defaultSpan: 'half',
    defaultVisible: true,
  },
  {
    id: 'brigade_table',
    title: 'Зведена таблиця по бригадах',
    subtitle: 'Детальна матриця фактичних показників із втратами та точністю',
    category: 'brigades',
    chartType: 'Аналітична таблиця',
    defaultSpan: 'full',
    defaultVisible: true,
  },
];

interface WidgetDetails {
  sources: string[];
  formulas: string[];
  importance: string;
}

const WIDGET_DETAILS: Record<WidgetId, WidgetDetails> = {
  kpi_overview: {
    sources: [
      'Реєстр вильотів (SortieRecord): фактичні поля «Відправлено», «Влучання», «Не влучання», «Витрата БК».',
      'Фільтр періоду: враховуються лише записи, що потрапляють у вибраний часовий інтервал.',
    ],
    formulas: [
      'Закриті вильоти = Влучання + Не влучання',
      'Втрата = max(0, Відправлено − Влучання − Не влучання)',
      'Частка втрат (%) = round((Втрата / Відправлено) × 100)',
      'Точність (%) = round((Влучання / Відправлено) × 100)',
      'Завершеність (%) = round((Закриті вильоти / Відправлено) × 100)',
      'Влучань на 1 БК = Влучання / Витрата БК',
    ],
    importance:
      'Дає миттєвий зріз фактичної бойової роботи за період: скільки бортів відправлено, яка частка закрита з результатом, який рівень втрат і наскільки ефективно витрачається боєкомплект.',
  },
  brigade_funnel_bar: {
    sources: [
      'Реєстр вильотів (SortieRecord), згрупований за полем «Бригада».',
      'Підсумовуються поля: Відправлено, Влучання, Не влучання та обчислюється Втрата.',
    ],
    formulas: [
      'Втрата = max(0, Відправлено − Влучання − Не влучання)',
      'Для кожної бригади B: Σ(Відправлено), Σ(Влучання), Σ(Не влучання), Σ(Втрата)',
      'Сортування: за спаданням Σ(Влучання), далі за Σ(Відправлено)',
    ],
    importance:
      'Дозволяє швидко порівняти фактичний обсяг роботи кожної бригади та одразу бачити, скільки вильотів завершилися влучанням, промахом або втратою.',
  },
  brigade_accuracy_horizontal: {
    sources: [
      'Реєстр вильотів (SortieRecord), згрупований за полем «Бригада».',
      'Використовуються суми «Відправлено», «Влучання» та «Не влучання».',
    ],
    formulas: [
      'Точність (%) = round((Влучання / Відправлено) × 100)',
      'Втрата = max(0, Відправлено − Влучання − Не влучання)',
      'Частка втрат (%) = round((Втрата / Відправлено) × 100)',
      'Сортування: за спаданням точності (%), при рівності — за часткою втрат та кількістю влучань',
    ],
    importance:
      'Чесно порівнює великі та малі підрозділи за якістю ураження та рівнем збереження бортів у відсотках.',
  },
  brigade_radar: {
    sources: [
      'Топ-4 бригади з реєстру вильотів за кількістю підтверджених влучань у вибраному періоді.',
      '5 критеріїв: Збереження %, Відправка, Точність %, Завершеність %, Влучання.',
      'Інтерактивна легенда внизу: натисніть на колір бригади, щоб вивести її на перший план.',
    ],
    formulas: [
      'Збереження % (0–100) = 100 − Частка втрат (%)',
      'Відправка (0–100) = round((Відправлено_B / max(Відправлено)) × 100)',
      'Точність % (0–100) = Точність_B (%)',
      'Завершеність % (0–100) = round(((Влучання + Не влучання) / Відправлено) × 100)',
      'Влучання (0–100) = round((Влучання_B / max(Влучання)) × 100)',
    ],
    importance:
      'Візуалізує сильні та слабкі сторони провідних бригад: хто бере обсягом, а хто — високою точністю та мінімальними втратами. Клік по бригаді в легенді виділяє її поверх інших.',
  },
  mission_conversion_funnel: {
    sources: [
      'Агреговані підсумки реєстру вильотів (SortieRecord) за обраний період.',
      'Етапи: Відправлено → Отримано результат → Влучань в ціль · окремо показана Втрата.',
    ],
    formulas: [
      'Отримано результат = Влучання + Не влучання',
      'Втрата = max(0, Відправлено − Влучання − Не влучання)',
      'Частка етапу (%) = round((Значення етапу / Відправлено) × 100)',
    ],
    importance:
      'Показує, як фактичні відправки конвертуються в підтверджені результати, влучання або втрати на кожному кроці бойового циклу.',
  },
  mission_munition_effectiveness: {
    sources: [
      'Реєстр вильотів (SortieRecord), згрупований за полем «Засіб ураження» (munition), без категорії «РОЗВІДКА».',
      'Поля: completedHits, missedHits, dispatchedSorties.',
    ],
    formulas: [
      'Втрата = max(0, Відправлено − (Влучання + Не влучання))',
      'Точність типу БК (%) = round((Влучання / Відправлено) × 100)',
      'Сортування: за загальною інтенсивністю застосування засобу',
    ],
    importance:
      'Допомагає оцінити, які типи дронів та боєприпасів дають найвищу результативність по поточних цілях, а які мають підвищений відсоток промахів або втрат.',
  },
  period_timeline_area: {
    sources: [
      'Реєстр вильотів (SortieRecord): часова мітка запису.',
      'Кількісні поля: Відправлено, Влучання, Не влучання.',
    ],
    formulas: [
      'Групування за часовими слотами: по годинах або по днях (у режимі «Авто» — по годинах, якщо діапазон ≤ 48 год, інакше по днях).',
      'У кожному слоті t: Σ(Відправлено_t), Σ(Влучання_t), Σ(Не влучання_t)',
    ],
    importance:
      'Відстежує хвилі бойової активності у часі, дозволяючи зіставляти інтенсивність відправок із результативністю та вчасно фіксувати спад або перевантаження.',
  },
  period_cumulative_line: {
    sources: [
      'Реєстр вильотів (SortieRecord), згрупований за унікальним ID місії (missionId).',
      'Поля: Відправлено (dispatchedSorties), Влучання (completedHits), Не влучання (missedHits).',
    ],
    formulas: [
      'Втрата_M = max(0, Відправлено_M − Влучання_M − Не влучання_M)',
      'Частка втрат_M (%) = round((Втрата_M / Відправлено_M) × 100)',
      'Загальне відношення = Відправлено / Втрата (скільки вильотів на 1 втрату)',
    ],
    importance:
      'Показує, на яких саме місіях співвідношення загальної кількості вильотів до втрат було найвигіднішим або, навпаки, критично погіршилось.',
  },
  period_hourly_heatmap: {
    sources: [
      'Реєстр вильотів (SortieRecord) — година доби (00–23) кожної відправки.',
      'Журнал подій (EventLogEntry) — година доби кожної зафіксованої події.',
    ],
    formulas: [
      'Для кожної години h ∈ [0..23]: Σ(Відправлено в годину h) та кількість подій у журналі в годину h',
    ],
    importance:
      'Виявляє пікові години навантаження на координаційний центр і екіпажі. Допомагає раціонально планувати графік змін чергових та резервування каналів зв’язку.',
  },
  center_loss_dynamics: {
    sources: [
      'Реєстр вильотів (SortieRecord), згрупований за часовими слотами (година або день).',
      'Поля: Відправлено, Влучання, Не влучання.',
    ],
    formulas: [
      'Втрата_t = max(0, Відправлено_t − Влучання_t − Не влучання_t)',
      'Частка втрат_t (%) = round((Втрата_t / Відправлено_t) × 100)',
    ],
    importance:
      'Допомагає координаційному центру вчасно виявляти піки дії ворожого РЕБ/ППО або збої зв’язку, коли відсоток втрат різко зростає.',
  },
  center_sector_load: {
    sources: [
      'Реєстр вильотів (SortieRecord): поле «В смузі» (inSector) та прив’язка місії з журналу подій.',
      'Якщо для старого запису смуга не вказана — групується як «Не вказано».',
    ],
    formulas: [
      'По кожній смузі S: Σ(Відправлено), Σ(Влучання), Σ(Втрата)',
      'Втрата = max(0, Відправлено − Влучання − Не влучання)',
    ],
    importance:
      'Показує баланс підтримки суміжних підрозділів і концентрацію бойових зусиль по смугах відповідальності.',
  },
  center_corrections_audit: {
    sources: [
      'Реєстр вильотів (SortieRecord): прапорець hasCorrection та помітка [КОРИГУВАННЯ] у примітці.',
      'Журнал подій (EventLogEntry): записи з текстом «ПОМІТКА БД: КОРИГУВАННЯ».',
    ],
    formulas: [
      'Частка коригувань (%) = round((Записів із коригуванням / Усього записів) × 100)',
      'Таблиця за бригадами: кількість коригованих вильотів та подій списання',
    ],
    importance:
      'Забезпечує прозорий аудит дисципліни обліку та допомагає виявляти підрозділи або етапи з частими помилками первинного вводу.',
  },
  center_mission_tempo: {
    sources: [
      'Реєстр вильотів (SortieRecord): унікальні бригади в межах кожного ID місії.',
      'Журнал подій (EventLogEntry): часові мітки першої відправки та першого влучання по місії.',
    ],
    formulas: [
      'Середня к-сть бригад на місію = Σ(унікальних бригад у місії) / Кількість місій',
      'Час реакції місії (хв) = max(0, round((t_першого_влучання − t_першої_відправки) / 60000))',
      'Середній час реакції = середнє по місіях, де зафіксовано обидві події',
    ],
    importance:
      'Оцінює злагодженість взаємодії між екіпажами різних бригад і швидкість циклу ураження під управлінням координаційного центру.',
  },
  mission_comparison: {
    sources: [
      'Реєстр вильотів (SortieRecord): унікальні ID місій (missionId) та кількісні поля.',
      'Журнал подій (EventLogEntry) і поточна місія: підсумковий статус кожної унікальної місії.',
    ],
    formulas: [
      'По кожній місії M: Σ(Відправлено), Σ(Влучання), Σ(Не влучання)',
      'По кожному статусу: кількість унікальних місій із цим останнім статусом (кожна місія враховується 1 раз)',
    ],
    importance:
      'Дає змогу порівнювати масштаб і результативність різних місій між собою та бачити реальний розподіл фінальних статусів саме по унікальних місіях.',
  },
  brigade_table: {
    sources: [
      'Повний реєстр вильотів (SortieRecord) у межах обраного періоду, агрегований по кожній бригаді.',
    ],
    formulas: [
      'Втрата = max(0, Відправлено − Влучання − Не влучання)',
      'Втрати (%) = round((Втрата / Відправлено) × 100)',
      'Точність (%) = round((Влучання / Відправлено) × 100)',
    ],
    importance:
      'Зручна зведена матриця для звітності, нарад і швидкої перевірки фактичних цифр, втрат і точності по кожній бригаді.',
  },
};

const DEFAULT_LAYOUT: WidgetLayoutItem[] = WIDGET_CATALOG.map((w) => ({
  id: w.id,
  visible: w.defaultVisible,
  span: w.defaultSpan,
}));

const META_BY_ID = new Map<WidgetId, WidgetMeta>(WIDGET_CATALOG.map((w) => [w.id, w]));

const COLORS = {
  blue: '#6CA6CD',
  dispatched: '#96AD7A',
  hits: '#57C96B',
  missed: '#E3B448',
  loss: '#D96B6B',
  pending: '#7F8E9E',
  olive: '#7C9059',
  radar: ['#57C96B', '#6CA6CD', '#E3B448', '#C084FC'],
  outcomes: ['#57C96B', '#6CA6CD', '#E3B448', '#D96B6B', '#9E7BB5'],
};

function normalizeLayout(rawList: unknown): WidgetLayoutItem[] {
  if (!Array.isArray(rawList)) return DEFAULT_LAYOUT;
  const validIds = new Set(WIDGET_CATALOG.map((w) => w.id));
  const seen = new Set<WidgetId>();
  const cleaned: WidgetLayoutItem[] = [];
  for (const item of rawList as Partial<WidgetLayoutItem>[]) {
    if (item && item.id && validIds.has(item.id) && !seen.has(item.id)) {
      seen.add(item.id);
      cleaned.push({
        id: item.id,
        visible: Boolean(item.visible),
        span: isValidSpan(item.span) ? item.span : 'half',
      });
    }
  }
  for (const def of DEFAULT_LAYOUT) {
    if (!seen.has(def.id)) cleaned.push(def);
  }
  return cleaned;
}

function loadLayout(): WidgetLayoutItem[] {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    return normalizeLayout(JSON.parse(raw));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function loadScenarios(): StatsScenario[] {
  try {
    const raw = localStorage.getItem(SCENARIOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const validCategories = new Set<StatCategory>(['all', 'brigades', 'center', 'mission', 'period']);
    const validPeriods = new Set<PeriodPreset>(['today', '24h', '7d', '30d', 'all', 'custom']);
    const validGran = new Set(['auto', 'hour', 'day']);
    return parsed
      .filter((s): s is StatsScenario => Boolean(s && typeof s === 'object' && typeof (s as StatsScenario).id === 'string' && typeof (s as StatsScenario).name === 'string'))
      .map((s) => ({
        id: s.id,
        name: s.name.trim() || 'Без назви',
        updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
        layout: normalizeLayout(s.layout),
        categoryFilter: validCategories.has(s.categoryFilter) ? s.categoryFilter : 'all',
        periodPreset: validPeriods.has(s.periodPreset) ? s.periodPreset : 'all',
        customFrom: typeof s.customFrom === 'string' ? s.customFrom : undefined,
        customTo: typeof s.customTo === 'string' ? s.customTo : undefined,
        missionFilter: typeof s.missionFilter === 'string' ? s.missionFilter : 'all',
        timelineGranularity: validGran.has(s.timelineGranularity) ? s.timelineGranularity : 'auto',
      }));
  } catch {
    return [];
  }
}

function parseTimestamp(iso?: string, fallbackFormatted?: string): Date | null {
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (fallbackFormatted) {
    const m = fallbackFormatted.match(
      /(\d{2})\.(\d{2})\.(\d{4})(?:[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (m) {
      const [, dd, mm, yyyy, hh = '00', mi = '00', ss = '00'] = m;
      const d = new Date(
        Number(yyyy),
        Number(mm) - 1,
        Number(dd),
        Number(hh),
        Number(mi),
        Number(ss)
      );
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return null;
}

function pct(num: number, den: number): number {
  if (den <= 0) return 0;
  return Math.round((num / den) * 100);
}

function toInputDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number | string;
    color?: string;
    unit?: string;
  }>;
  label?: string;
  suffix?: string;
}

const TacticalTooltip: React.FC<CustomTooltipProps> = ({ active, payload, label, suffix }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-[#13191F] border border-[#3B4B5A] rounded px-3 py-2 text-xs shadow-xl space-y-1">
      {label !== undefined && label !== '' && (
        <div className="font-semibold text-[#E8EFE4] border-b border-[#27323D] pb-1 mb-1">
          {label}
        </div>
      )}
      {payload.map((entry, idx) => (
        <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[#B4C3D1]">
            <span
              className="w-2 h-2 rounded-xs shrink-0"
              style={{ backgroundColor: entry.color || '#96AD7A' }}
            />
            <span>{entry.name}</span>
          </span>
          <span className="font-mono-tabular font-semibold text-[#EDF3E9]">
            {entry.value}
            {entry.unit || suffix || ''}
          </span>
        </div>
      ))}
    </div>
  );
};

interface LegendFilterItem {
  key: string;
  label: string;
  color: string;
}

const SeriesLegendFilter: React.FC<{
  items: LegendFilterItem[];
  activeKey: string | null;
  onToggle: (key: string) => void;
  onReset: () => void;
  compact?: boolean;
}> = ({ items, activeKey, onToggle, onReset, compact = false }) => (
  <div
    className={`flex flex-wrap items-center justify-center gap-1.5 border-t border-[#26313C] ${
      compact ? 'pt-1' : 'pt-1.5'
    }`}
  >
    {items.map((item) => {
      const isFocused = activeKey === item.key;
      const isDimmed = activeKey !== null && !isFocused;
      return (
        <button
          key={item.key}
          type="button"
          aria-pressed={isFocused}
          onClick={() => onToggle(item.key)}
          title={
            isFocused
              ? 'Натисніть повторно, щоб показати всі'
              : `Вивести «${item.label}» на перший план`
          }
          className={`${
            compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
          } rounded flex items-center gap-1.5 border transition-all cursor-pointer ${
            isFocused
              ? 'bg-[#283629] border-[#78A66B] text-[#F1F7EC] font-semibold'
              : isDimmed
              ? 'bg-[#151B21] border-[#26313C] text-[#788A9B] opacity-50 hover:opacity-85'
              : 'bg-[#182027] border-[#2E3B47] text-[#CBD6E2] hover:border-[#4B5F73]'
          }`}
        >
          <span
            className={`${compact ? 'w-2 h-2' : 'w-2.5 h-2.5'} rounded-xs shrink-0`}
            style={{ backgroundColor: item.color }}
          />
          <span className="truncate max-w-[120px]">{item.label}</span>
        </button>
      );
    })}
    {activeKey !== null && (
      <button
        type="button"
        onClick={onReset}
        className={`${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        } rounded bg-[#222B34] hover:bg-[#2E3B47] border border-[#3E4F60] text-[#B8C7D6] cursor-pointer`}
      >
        Показати всі
      </button>
    )}
  </div>
);

interface StatisticsDashboardProps {
  mission: MissionConfig;
  sorties: SortieRecord[];
  events: EventLogEntry[];
  channels: ChannelStatus[];
}

export const StatisticsDashboard: React.FC<StatisticsDashboardProps> = ({
  mission,
  sorties,
  events,
}) => {
  const [layout, setLayout] = useState<WidgetLayoutItem[]>(() => loadLayout());
  const [isEditing, setIsEditing] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<StatCategory>('all');
  const [missionFilter, setMissionFilter] = useState<string>('all');
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return toInputDate(d);
  });
  const [customTo, setCustomTo] = useState<string>(() => toInputDate(new Date()));
  const [timelineGranularity, setTimelineGranularity] = useState<'auto' | 'hour' | 'day'>('auto');
  const [focusedBrigade, setFocusedBrigade] = useState<string | null>(null);
  const [focusedSeries, setFocusedSeries] = useState<Record<string, string | null>>({});

  const getSeriesFocus = (chartKey: string): string | null => focusedSeries[chartKey] ?? null;
  const toggleSeriesFocus = (chartKey: string, seriesKey: string) => {
    setFocusedSeries((prev) => ({
      ...prev,
      [chartKey]: prev[chartKey] === seriesKey ? null : seriesKey,
    }));
  };
  const resetSeriesFocus = (chartKey: string) => {
    setFocusedSeries((prev) => ({ ...prev, [chartKey]: null }));
  };
  const [draggedId, setDraggedId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);
  const [activeInfoWidgetId, setActiveInfoWidgetId] = useState<WidgetId | null>(null);
  const [scenarios, setScenarios] = useState<StatsScenario[]>(() => loadScenarios());
  const [activeScenarioId, setActiveScenarioId] = useState<string>('');
  const [isSavingScenario, setIsSavingScenario] = useState(false);
  const [scenarioNameDraft, setScenarioNameDraft] = useState('');
  const [scenarioFeedback, setScenarioFeedback] = useState<string | null>(null);
  const [confirmDeleteScenarioId, setConfirmDeleteScenarioId] = useState<string | null>(null);

  const closeInfoModal = useCallback(() => setActiveInfoWidgetId(null), []);
  const { dialogRef: infoDialogRef, backdropProps: infoBackdropProps } = useBackdropClose(
    activeInfoWidgetId !== null,
    closeInfoModal
  );

  useEffect(() => {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  }, [layout]);

  useEffect(() => {
    localStorage.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(scenarios));
  }, [scenarios]);

  useEffect(() => {
    if (!scenarioFeedback) return;
    const t = window.setTimeout(() => setScenarioFeedback(null), 2800);
    return () => window.clearTimeout(t);
  }, [scenarioFeedback]);

  // Period bounds calculation
  const dateBounds = useMemo(() => {
    const now = new Date();
    if (periodPreset === 'all') return { start: null as Date | null, end: null as Date | null };
    if (periodPreset === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return { start, end: now };
    }
    if (periodPreset === '24h') {
      return { start: new Date(now.getTime() - 24 * 3600 * 1000), end: now };
    }
    if (periodPreset === '7d') {
      return { start: new Date(now.getTime() - 7 * 24 * 3600 * 1000), end: now };
    }
    if (periodPreset === '30d') {
      return { start: new Date(now.getTime() - 30 * 24 * 3600 * 1000), end: now };
    }
    const rawStart = customFrom ? new Date(`${customFrom}T00:00:00`) : null;
    const rawEnd = customTo ? new Date(`${customTo}T23:59:59.999`) : null;
    let start = rawStart && !Number.isNaN(rawStart.getTime()) ? rawStart : null;
    let end = rawEnd && !Number.isNaN(rawEnd.getTime()) ? rawEnd : null;
    if (start && end && start > end) {
      const swappedStart = new Date(`${customTo}T00:00:00`);
      const swappedEnd = new Date(`${customFrom}T23:59:59.999`);
      start = swappedStart;
      end = swappedEnd;
    }
    return { start, end };
  }, [periodPreset, customFrom, customTo]);

  const missionOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    let hasUnassigned = false;

    const currentId = (mission.id || '').trim();
    if (currentId) {
      map.set(currentId, { id: currentId, name: (mission.name || '').trim(), count: 0 });
    }

    sorties.forEach((s) => {
      const id = (s.missionId || '').trim();
      if (!id) {
        hasUnassigned = true;
        return;
      }
      const existing = map.get(id);
      if (existing) {
        existing.count += 1;
        if (!existing.name && s.missionName?.trim()) {
          existing.name = s.missionName.trim();
        }
      } else {
        map.set(id, { id, name: (s.missionName || '').trim(), count: 1 });
      }
    });

    events.forEach((ev) => {
      const id = (ev.missionId || '').trim();
      if (!id) {
        hasUnassigned = true;
        return;
      }
      const existing = map.get(id);
      if (!existing) {
        map.set(id, { id, name: (ev.missionName || '').trim(), count: 0 });
      } else if (!existing.name && ev.missionName?.trim()) {
        existing.name = ev.missionName.trim();
      }
    });

    const items = Array.from(map.values()).sort((a, b) => {
      if (a.id === currentId) return -1;
      if (b.id === currentId) return 1;
      return b.count - a.count || a.id.localeCompare(b.id, 'uk');
    });

    return { items, hasUnassigned };
  }, [sorties, events, mission.id, mission.name]);

  const filteredSorties = useMemo(() => {
    return sorties.filter((s) => {
      if (missionFilter === '__none__') {
        if ((s.missionId || '').trim() !== '') return false;
      } else if (missionFilter !== 'all') {
        if ((s.missionId || '').trim() !== missionFilter) return false;
      }
      if (!dateBounds.start && !dateBounds.end) return true;
      const dt = parseTimestamp(s.entryTimestamp, s.entryTimeFormatted || s.sortieTime);
      if (!dt) return true;
      if (dateBounds.start && dt < dateBounds.start) return false;
      if (dateBounds.end && dt > dateBounds.end) return false;
      return true;
    });
  }, [sorties, dateBounds, missionFilter]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (missionFilter === '__none__') {
        if ((ev.missionId || '').trim() !== '') return false;
      } else if (missionFilter !== 'all') {
        if ((ev.missionId || '').trim() !== missionFilter) return false;
      }
      if (!dateBounds.start && !dateBounds.end) return true;
      const dt = parseTimestamp(ev.timestamp, `${ev.dateFormatted} ${ev.timeFormatted}`);
      if (!dt) return true;
      if (dateBounds.start && dt < dateBounds.start) return false;
      if (dateBounds.end && dt > dateBounds.end) return false;
      return true;
    });
  }, [events, dateBounds, missionFilter]);

  // Comprehensive analytics computed from filtered data
  const analytics = useMemo(() => {
    const totals = filteredSorties.reduce(
      (acc, s) => {
        acc.records += 1;
        acc.dispatched += s.dispatchedSorties || 0;
        acc.completed += s.completedSorties || 0;
        acc.hits += s.completedHits || 0;
        acc.missed += s.missedHits || 0;
        acc.ammo += s.dispatchedAmmo || 0;
        return acc;
      },
      {
        records: 0,
        dispatched: 0,
        completed: 0,
        hits: 0,
        missed: 0,
        ammo: 0,
      }
    );

    const resolved = totals.hits + totals.missed;
    const totalLoss = Math.max(0, totals.dispatched - totals.hits - totals.missed);
    const lossRate = pct(totalLoss, totals.dispatched);
    const hitRate = pct(totals.hits, totals.dispatched);
    const missRate = pct(totals.missed, resolved);
    const closureRate = pct(resolved, totals.dispatched);
    const hitsPerAmmo = totals.ammo > 0 ? (totals.hits / totals.ammo).toFixed(2) : '0.00';

    // 1. Brigades
    const brigadeMap = new Map<
      string,
      {
        brigade: string;
        records: number;
        dispatched: number;
        hits: number;
        missed: number;
        ammo: number;
      }
    >();
    filteredSorties.forEach((s) => {
      const key = s.brigade || 'Без назви';
      const cur = brigadeMap.get(key) || {
        brigade: key,
        records: 0,
        dispatched: 0,
        hits: 0,
        missed: 0,
        ammo: 0,
      };
      cur.records += 1;
      cur.dispatched += s.dispatchedSorties || 0;
      cur.hits += s.completedHits || 0;
      cur.missed += s.missedHits || 0;
      cur.ammo += s.dispatchedAmmo || 0;
      brigadeMap.set(key, cur);
    });

    const brigadeList = Array.from(brigadeMap.values())
      .map((b) => {
        const bResolved = b.hits + b.missed;
        const loss = Math.max(0, b.dispatched - b.hits - b.missed);
        const bLossRate = pct(loss, b.dispatched);
        return {
          ...b,
          loss,
          lossRate: bLossRate,
          retentionRate: b.dispatched > 0 ? Math.max(0, 100 - bLossRate) : 0,
          hitRate: pct(b.hits, b.dispatched),
          closureRate: pct(bResolved, b.dispatched),
        };
      })
      .sort((a, b) => b.hits - a.hits || b.dispatched - a.dispatched);

    const brigadeByAccuracy = [...brigadeList].sort(
      (a, b) => b.hitRate - a.hitRate || a.lossRate - b.lossRate || b.hits - a.hits
    );

    // Top 4 brigades for Radar Chart (normalized 0–100)
    const topRadarBrigades = brigadeList.slice(0, 4).map((b, idx) => ({
      ...b,
      color: COLORS.radar[idx % COLORS.radar.length],
    }));
    const maxDispatched = Math.max(1, ...topRadarBrigades.map((b) => b.dispatched));
    const maxHits = Math.max(1, ...topRadarBrigades.map((b) => b.hits));

    const radarData = [
      {
        metric: 'Збереження %',
        ...Object.fromEntries(topRadarBrigades.map((b) => [b.brigade, b.retentionRate])),
      },
      {
        metric: 'Відправка',
        ...Object.fromEntries(
          topRadarBrigades.map((b) => [b.brigade, Math.round((b.dispatched / maxDispatched) * 100)])
        ),
      },
      {
        metric: 'Точність %',
        ...Object.fromEntries(topRadarBrigades.map((b) => [b.brigade, b.hitRate])),
      },
      {
        metric: 'Завершеність %',
        ...Object.fromEntries(topRadarBrigades.map((b) => [b.brigade, b.closureRate])),
      },
      {
        metric: 'Влучання',
        ...Object.fromEntries(
          topRadarBrigades.map((b) => [b.brigade, Math.round((b.hits / maxHits) * 100)])
        ),
      },
    ];

    // 2. Mission & Munitions
    const munitionMap = new Map<
      string,
      { munition: string; hits: number; missed: number; dispatched: number }
    >();
    filteredSorties.forEach((s) => {
      const key = (s.munition || 'Не вказано').trim();
      if (key.toLowerCase().includes('розвідк')) return;
      const cur = munitionMap.get(key) || {
        munition: key,
        hits: 0,
        missed: 0,
        dispatched: 0,
      };
      cur.hits += s.completedHits || 0;
      cur.missed += s.missedHits || 0;
      cur.dispatched += s.dispatchedSorties || 0;
      munitionMap.set(key, cur);
    });
    const munitionData = Array.from(munitionMap.values())
      .map((m) => {
        const mRes = m.hits + m.missed;
        return {
          ...m,
          pending: Math.max(0, m.dispatched - mRes),
          accuracy: pct(m.hits, m.dispatched),
        };
      })
      .sort((a, b) => b.hits + b.missed + b.dispatched - (a.hits + a.missed + a.dispatched));

    // Resolve latest recorded mission status per unique mission ID from journal events
    const missionStatusFromEvents = new Map<string, { status: string; ts: number }>();
    events.forEach((ev) => {
      const title = (ev.title || '').trim();
      let parsedStatus: string | null = null;
      const doneMatch = title.match(/^Місію\s+(.+?)\s+завершено:\s*(.+)$/i);
      const restoredMatch = title.match(/^Місію\s+(.+?)\s+відновлено в роботу$/i);
      let mId = (ev.missionId || '').trim();
      if (doneMatch) {
        if (!mId) mId = doneMatch[1].trim();
        parsedStatus = doneMatch[2].trim();
      } else if (restoredMatch) {
        if (!mId) mId = restoredMatch[1].trim();
        parsedStatus = 'Активна';
      }
      if (!mId || !parsedStatus) return;
      const dt = parseTimestamp(ev.timestamp, `${ev.dateFormatted} ${ev.timeFormatted}`);
      const ts = dt ? dt.getTime() : 0;
      const prev = missionStatusFromEvents.get(mId);
      if (!prev || ts >= prev.ts) {
        missionStatusFromEvents.set(mId, { status: parsedStatus, ts });
      }
    });

    const missionMap = new Map<
      string,
      {
        id: string;
        dispatched: number;
        hits: number;
        missed: number;
        records: number;
        brigades: Set<string>;
        latestOutcome: string;
        latestOutcomeTs: number;
      }
    >();
    filteredSorties.forEach((s) => {
      const mId = (s.missionId || mission.id || 'Без ID').trim();
      const dt = parseTimestamp(s.entryTimestamp, s.entryTimeFormatted || s.sortieTime);
      const ts = dt ? dt.getTime() : 0;
      const cur = missionMap.get(mId) || {
        id: mId,
        dispatched: 0,
        hits: 0,
        missed: 0,
        records: 0,
        brigades: new Set<string>(),
        latestOutcome: s.outcome || 'Виліт триває',
        latestOutcomeTs: ts,
      };
      cur.dispatched += s.dispatchedSorties || 0;
      cur.hits += s.completedHits || 0;
      cur.missed += s.missedHits || 0;
      cur.records += 1;
      if (s.brigade) cur.brigades.add(s.brigade);
      if (ts >= cur.latestOutcomeTs && s.outcome) {
        cur.latestOutcome = s.outcome;
        cur.latestOutcomeTs = ts;
      }
      missionMap.set(mId, cur);
    });

    const currentMissionId = (mission.id || '').trim();
    const outcomeMap = new Map<string, number>();
    const missionComparisonData = Array.from(missionMap.values())
      .map((m) => {
        const loss = Math.max(0, m.dispatched - m.hits - m.missed);
        const lossRate = pct(loss, m.dispatched);
        let status: string;
        if (currentMissionId && m.id === currentMissionId) {
          status = mission.targetStatus || 'Активна';
        } else {
          const fromEvent = missionStatusFromEvents.get(m.id)?.status;
          if (fromEvent) {
            status = fromEvent;
          } else if (m.latestOutcome === 'Виліт триває') {
            status = 'Активна';
          } else {
            status = m.latestOutcome || 'Активна';
          }
        }
        outcomeMap.set(status, (outcomeMap.get(status) || 0) + 1);
        return {
          id: m.id,
          dispatched: m.dispatched,
          hits: m.hits,
          missed: m.missed,
          loss,
          lossRate,
          status,
          records: m.records,
          brigadeCount: m.brigades.size,
        };
      })
      .sort((a, b) => b.dispatched - a.dispatched);

    const outcomeData = Array.from(outcomeMap.entries())
      .map(([name, value]) => ({
        name,
        value,
      }))
      .sort((a, b) => b.value - a.value);

    const funnelSteps = [
      {
        label: 'Відправлено вильотів',
        value: totals.dispatched,
        percent: 100,
        color: COLORS.dispatched,
        subLabel: 'база',
      },
      {
        label: 'Отримано результат',
        value: resolved,
        percent: totals.dispatched > 0 ? Math.min(100, pct(resolved, totals.dispatched)) : 0,
        color: COLORS.missed,
        subLabel: `${totals.dispatched > 0 ? Math.min(100, pct(resolved, totals.dispatched)) : 0}% від відпр.`,
      },
      {
        label: 'Влучань в ціль',
        value: totals.hits,
        percent: totals.dispatched > 0 ? Math.min(100, pct(totals.hits, totals.dispatched)) : 0,
        color: COLORS.hits,
        subLabel: `${hitRate}% точність`,
      },
      {
        label: 'Втрата',
        value: totalLoss,
        percent: lossRate,
        color: COLORS.loss,
        subLabel: `${lossRate}% від відпр.`,
      },
    ];

    // 3. Period timeline & 24h heatmap
    const datedSorties = filteredSorties
      .map((s) => ({
        s,
        dt: parseTimestamp(s.entryTimestamp, s.entryTimeFormatted || s.sortieTime),
      }))
      .filter((x): x is { s: SortieRecord; dt: Date } => x.dt !== null)
      .sort((a, b) => a.dt.getTime() - b.dt.getTime());

    let useHourly = timelineGranularity === 'hour';
    if (timelineGranularity === 'auto') {
      if (datedSorties.length >= 2) {
        const spanHours =
          (datedSorties[datedSorties.length - 1].dt.getTime() - datedSorties[0].dt.getTime()) /
          3600000;
        useHourly = spanHours <= 48;
      } else {
        useHourly = true;
      }
    }

    const bucketMap = new Map<
      string,
      { key: string; label: string; dispatched: number; hits: number; missed: number; ammo: number }
    >();
    datedSorties.forEach(({ s, dt }) => {
      const dd = String(dt.getDate()).padStart(2, '0');
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const hh = String(dt.getHours()).padStart(2, '0');
      const key = useHourly
        ? `${dt.getFullYear()}-${mm}-${dd}-${hh}`
        : `${dt.getFullYear()}-${mm}-${dd}`;
      const label = useHourly ? `${dd}.${mm} ${hh}:00` : `${dd}.${mm}`;
      const cur = bucketMap.get(key) || {
        key,
        label,
        dispatched: 0,
        hits: 0,
        missed: 0,
        ammo: 0,
      };
      cur.dispatched += s.dispatchedSorties || 0;
      cur.hits += s.completedHits || 0;
      cur.missed += s.missedHits || 0;
      cur.ammo += s.dispatchedAmmo || 0;
      bucketMap.set(key, cur);
    });

    const timelineData = Array.from(bucketMap.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((row) => {
        const loss = Math.max(0, row.dispatched - row.hits - row.missed);
        return {
          ...row,
          loss,
          lossRate: pct(loss, row.dispatched),
        };
      });

    const hourlyHeatmap = Array.from({ length: 24 }, (_, hour) => ({
      hour: `${String(hour).padStart(2, '0')}`,
      label: `${String(hour).padStart(2, '0')}:00`,
      events: 0,
      dispatched: 0,
      hits: 0,
    }));
    datedSorties.forEach(({ s, dt }) => {
      const h = dt.getHours();
      hourlyHeatmap[h].dispatched += s.dispatchedSorties || 0;
      hourlyHeatmap[h].hits += s.completedHits || 0;
    });
    filteredEvents.forEach((ev) => {
      const dt = parseTimestamp(ev.timestamp, `${ev.dateFormatted} ${ev.timeFormatted}`);
      if (dt) hourlyHeatmap[dt.getHours()].events += 1;
    });

    const peakHour = hourlyHeatmap.reduce(
      (best, cur) =>
        cur.dispatched + cur.events > best.dispatched + best.events ? cur : best,
      hourlyHeatmap[0]
    );

    // 4. New Coordination Center metrics
    // 4a. Sector load («В смузі»)
    const missionSectorLookup = new Map<string, string>();
    events.forEach((ev) => {
      if (ev.missionId && ev.details) {
        const m = ev.details.match(/В смузі:\s*([^·]+)/i);
        if (m && m[1].trim() && !missionSectorLookup.has(ev.missionId)) {
          missionSectorLookup.set(ev.missionId, m[1].trim());
        }
      }
    });
    if (mission.id && typeof mission.inSector === 'string' && mission.inSector.trim()) {
      missionSectorLookup.set(mission.id, mission.inSector.trim());
    }

    const sectorMap = new Map<
      string,
      { sector: string; dispatched: number; hits: number; missed: number; loss: number }
    >();
    filteredSorties.forEach((s) => {
      const mId = s.missionId || mission.id;
      const sectorName =
        (typeof s.inSector === 'string' && s.inSector.trim()) ||
        missionSectorLookup.get(mId) ||
        'Не вказано';
      const cur = sectorMap.get(sectorName) || {
        sector: sectorName,
        dispatched: 0,
        hits: 0,
        missed: 0,
        loss: 0,
      };
      cur.dispatched += s.dispatchedSorties || 0;
      cur.hits += s.completedHits || 0;
      cur.missed += s.missedHits || 0;
      sectorMap.set(sectorName, cur);
    });
    const sectorLoadData = Array.from(sectorMap.values())
      .map((item) => ({
        ...item,
        loss: Math.max(0, item.dispatched - item.hits - item.missed),
      }))
      .sort((a, b) => b.dispatched - a.dispatched);

    // 4b. Corrections audit
    let correctedSortiesCount = 0;
    const correctionsByBrigade = new Map<
      string,
      { brigade: string; correctedSorties: number; correctionEvents: number }
    >();
    filteredSorties.forEach((s) => {
      const isCorrected = Boolean(s.hasCorrection || s.notes?.includes('[КОРИГУВАННЯ'));
      if (isCorrected) {
        correctedSortiesCount += 1;
        const key = s.brigade || 'Без назви';
        const cur = correctionsByBrigade.get(key) || {
          brigade: key,
          correctedSorties: 0,
          correctionEvents: 0,
        };
        cur.correctedSorties += 1;
        correctionsByBrigade.set(key, cur);
      }
    });
    let totalCorrectionEvents = 0;
    filteredEvents.forEach((ev) => {
      const isCorrEv =
        ev.details?.includes('КОРИГУВАННЯ') || ev.title?.toLowerCase().includes('коригування');
      if (isCorrEv) {
        totalCorrectionEvents += 1;
        const key = ev.brigade || 'Без бригади';
        const cur = correctionsByBrigade.get(key) || {
          brigade: key,
          correctedSorties: 0,
          correctionEvents: 0,
        };
        cur.correctionEvents += 1;
        correctionsByBrigade.set(key, cur);
      }
    });
    const cleanSortiesCount = Math.max(0, totals.records - correctedSortiesCount);
    const correctionRate = pct(correctedSortiesCount, totals.records);
    const correctionsDonut = [
      { name: 'Без коригувань', value: cleanSortiesCount, color: COLORS.hits },
      { name: 'З коригуванням', value: correctedSortiesCount, color: '#E8A86B' },
    ].filter((d) => d.value > 0);
    const correctionsTable = Array.from(correctionsByBrigade.values()).sort(
      (a, b) =>
        b.correctionEvents + b.correctedSorties - (a.correctionEvents + a.correctedSorties)
    );

    // 4c. Mission coordination & reaction tempo
    const missionTimings = new Map<string, { firstDispatch?: number; firstHit?: number }>();
    filteredEvents.forEach((ev) => {
      const mId = ev.missionId || mission.id;
      const dt = parseTimestamp(ev.timestamp, `${ev.dateFormatted} ${ev.timeFormatted}`);
      if (!dt || !mId) return;
      const ts = dt.getTime();
      const cur = missionTimings.get(mId) || {};
      if (ev.category === 'відправлено' || ev.category === 'виліт') {
        if (cur.firstDispatch === undefined || ts < cur.firstDispatch) cur.firstDispatch = ts;
      }
      if (ev.category === 'влучання' || ev.category === 'ураження') {
        if (cur.firstHit === undefined || ts < cur.firstHit) cur.firstHit = ts;
      }
      missionTimings.set(mId, cur);
    });
    const reactionMinutes: number[] = [];
    missionTimings.forEach((t) => {
      if (t.firstDispatch !== undefined && t.firstHit !== undefined && t.firstHit >= t.firstDispatch) {
        reactionMinutes.push(Math.round((t.firstHit - t.firstDispatch) / 60000));
      }
    });
    const avgReactionMin =
      reactionMinutes.length > 0
        ? Math.round(reactionMinutes.reduce((s, v) => s + v, 0) / reactionMinutes.length)
        : null;
    const avgBrigadesPerMission =
      missionComparisonData.length > 0
        ? (
            missionComparisonData.reduce((s, m) => s + m.brigadeCount, 0) /
            missionComparisonData.length
          ).toFixed(1)
        : '0.0';
    const missionTempoData = missionComparisonData.slice(0, 10).map((m) => {
      const t = missionTimings.get(m.id);
      const reaction =
        t && t.firstDispatch !== undefined && t.firstHit !== undefined && t.firstHit >= t.firstDispatch
          ? Math.round((t.firstHit - t.firstDispatch) / 60000)
          : 0;
      return {
        id: m.id,
        brigades: m.brigadeCount,
        dispatched: m.dispatched,
        reactionMin: reaction,
      };
    });

    return {
      totals,
      resolved,
      totalLoss,
      lossRate,
      hitRate,
      missRate,
      closureRate,
      hitsPerAmmo,
      brigadeList,
      brigadeByAccuracy,
      topRadarBrigades,
      radarData,
      munitionData,
      missionComparisonData,
      outcomeData,
      funnelSteps,
      useHourly,
      timelineData,
      hourlyHeatmap,
      peakHour,
      sectorLoadData,
      correctedSortiesCount,
      totalCorrectionEvents,
      correctionRate,
      correctionsDonut,
      correctionsTable,
      avgReactionMin,
      avgBrigadesPerMission,
      missionTempoData,
    };
  }, [
    filteredSorties,
    filteredEvents,
    events,
    mission.id,
    mission.inSector,
    mission.targetStatus,
    timelineGranularity,
  ]);

  useEffect(() => {
    if (
      focusedBrigade &&
      !analytics.topRadarBrigades.some((b) => b.brigade === focusedBrigade)
    ) {
      setFocusedBrigade(null);
    }
  }, [focusedBrigade, analytics.topRadarBrigades]);

  // Layout mutations
  const toggleWidgetVisible = (id: WidgetId) => {
    setLayout((prev) =>
      prev.map((item) => (item.id === id ? { ...item, visible: !item.visible } : item))
    );
  };

  const toggleWidgetSpan = (id: WidgetId) => {
    setLayout((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const idx = SPAN_ORDER.indexOf(item.span);
        const nextSpan = SPAN_ORDER[(idx + 1) % SPAN_ORDER.length];
        return { ...item, span: nextSpan };
      })
    );
  };

  const applyGridColumns = (cols: 2 | 3 | 4) => {
    const targetSpan: WidgetSpan = cols === 4 ? 'quarter' : cols === 3 ? 'third' : 'half';
    setLayout((prev) =>
      prev.map((item) => {
        if (item.id === 'kpi_overview') return { ...item, span: 'full' };
        return { ...item, span: targetSpan };
      })
    );
    setScenarioFeedback(`Сітку встановлено: ${cols} колонки`);
  };

  const handleSaveNewScenario = () => {
    const trimmed = scenarioNameDraft.trim();
    if (!trimmed) return;
    const nowIso = new Date().toISOString();
    const existingByName = scenarios.find(
      (s) => s.name.toLowerCase() === trimmed.toLowerCase()
    );
    const snapshot: Omit<StatsScenario, 'id' | 'name'> = {
      updatedAt: nowIso,
      layout: layout.map((it) => ({ ...it })),
      categoryFilter,
      periodPreset,
      customFrom: periodPreset === 'custom' ? customFrom : undefined,
      customTo: periodPreset === 'custom' ? customTo : undefined,
      missionFilter,
      timelineGranularity,
    };

    if (existingByName) {
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === existingByName.id ? { ...existingByName, name: trimmed, ...snapshot } : s
        )
      );
      setActiveScenarioId(existingByName.id);
      setScenarioFeedback(`Сценарій «${trimmed}» оновлено`);
    } else {
      const id = `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      setScenarios((prev) => [{ id, name: trimmed, ...snapshot }, ...prev]);
      setActiveScenarioId(id);
      setScenarioFeedback(`Сценарій «${trimmed}» збережено`);
    }
    setScenarioNameDraft('');
    setIsSavingScenario(false);
  };

  const handleOverwriteActiveScenario = () => {
    const target = scenarios.find((s) => s.id === activeScenarioId);
    if (!target) return;
    setScenarios((prev) =>
      prev.map((s) =>
        s.id === target.id
          ? {
              ...s,
              updatedAt: new Date().toISOString(),
              layout: layout.map((it) => ({ ...it })),
              categoryFilter,
              periodPreset,
              customFrom: periodPreset === 'custom' ? customFrom : undefined,
              customTo: periodPreset === 'custom' ? customTo : undefined,
              missionFilter,
              timelineGranularity,
            }
          : s
      )
    );
    setScenarioFeedback(`Сценарій «${target.name}» оновлено`);
  };

  const handleApplyScenario = (scenarioId: string) => {
    setActiveScenarioId(scenarioId);
    if (!scenarioId) return;
    const found = scenarios.find((s) => s.id === scenarioId);
    if (!found) return;
    setLayout(normalizeLayout(found.layout));
    setCategoryFilter(found.categoryFilter);
    setPeriodPreset(found.periodPreset);
    if (found.customFrom) setCustomFrom(found.customFrom);
    if (found.customTo) setCustomTo(found.customTo);
    setMissionFilter(found.missionFilter);
    setTimelineGranularity(found.timelineGranularity);
    setFocusedBrigade(null);
    setScenarioFeedback(`Застосовано сценарій «${found.name}»`);
  };

  const handleDeleteScenario = (scenarioId: string) => {
    const found = scenarios.find((s) => s.id === scenarioId);
    setScenarios((prev) => prev.filter((s) => s.id !== scenarioId));
    if (activeScenarioId === scenarioId) setActiveScenarioId('');
    setConfirmDeleteScenarioId(null);
    if (found) setScenarioFeedback(`Сценарій «${found.name}» видалено`);
  };

  const moveWidget = (id: WidgetId, direction: -1 | 1) => {
    setLayout((prev) => {
      const visibleIds = prev
        .filter((it) => {
          if (!it.visible) return false;
          if (categoryFilter === 'all') return true;
          return META_BY_ID.get(it.id)?.category === categoryFilter;
        })
        .map((it) => it.id);
      const pos = visibleIds.indexOf(id);
      const targetPos = pos + direction;
      if (pos === -1 || targetPos < 0 || targetPos >= visibleIds.length) return prev;
      const swapId = visibleIds[targetPos];
      const idxA = prev.findIndex((it) => it.id === id);
      const idxB = prev.findIndex((it) => it.id === swapId);
      if (idxA === -1 || idxB === -1) return prev;
      const next = [...prev];
      [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
      return next;
    });
  };

  const reorderByDrop = (sourceId: WidgetId, targetId: WidgetId) => {
    if (sourceId === targetId) return;
    setLayout((prev) => {
      const fromIdx = prev.findIndex((it) => it.id === sourceId);
      const toIdx = prev.findIndex((it) => it.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const showAllWidgets = () => {
    setLayout((prev) => prev.map((it) => ({ ...it, visible: true })));
  };

  const resetLayout = () => {
    setLayout(DEFAULT_LAYOUT);
    setActiveScenarioId('');
    setScenarioFeedback('Макет скинуто до стандартного');
  };

  const visibleWidgets = useMemo(() => {
    return layout.filter((item) => {
      if (!item.visible) return false;
      if (categoryFilter === 'all') return true;
      return META_BY_ID.get(item.id)?.category === categoryFilter;
    });
  }, [layout, categoryFilter]);

  const hiddenCount = layout.filter((item) => !item.visible).length;

  const renderEmpty = (text = 'Недостатньо даних за обраний період') => (
    <div className="h-56 flex items-center justify-center text-xs text-[#8395A7] border border-dashed border-[#2F3B47] rounded bg-[#161C22]/50">
      {text}
    </div>
  );

  const renderWidgetBody = (id: WidgetId) => {
    switch (id) {
      case 'kpi_overview':
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
            {[
              {
                label: 'Відправлено вильотів',
                value: analytics.totals.dispatched,
                sub: `Записів: ${analytics.totals.records}`,
                accent: 'text-[#B5CC97]',
              },
              {
                label: 'Закрито з результатом',
                value: analytics.resolved,
                sub: `Завершеність: ${analytics.closureRate}%`,
                accent: 'text-[#8EC3E6]',
              },
              {
                label: 'Влучань в ціль',
                value: analytics.totals.hits,
                sub: `Точність: ${analytics.hitRate}%`,
                accent: 'text-[#6FE082]',
              },
              {
                label: 'НЕ влучань в ціль',
                value: analytics.totals.missed,
                sub: `Частка: ${analytics.missRate}%`,
                accent: 'text-[#E8BE62]',
              },
              {
                label: 'Втрата',
                value: analytics.totalLoss,
                sub: `Частка втрат: ${analytics.lossRate}%`,
                accent: 'text-[#E88B8B]',
              },
              {
                label: 'Використано БК',
                value: analytics.totals.ammo,
                sub: `Влучань / БК: ${analytics.hitsPerAmmo}`,
                accent: 'text-[#E9F0E5]',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-[#161C22] border border-[#2C3743] rounded p-3 flex flex-col justify-between"
              >
                <div className="text-[11px] text-[#92A3B4] leading-snug">{kpi.label}</div>
                <div className={`text-2xl font-mono-tabular font-bold mt-1.5 ${kpi.accent}`}>
                  {kpi.value}
                </div>
                <div className="text-[11px] font-mono-tabular text-[#7F91A3] mt-1">{kpi.sub}</div>
              </div>
            ))}
          </div>
        );

      case 'brigade_funnel_bar': {
        if (analytics.brigadeList.length === 0) return renderEmpty();
        const active = getSeriesFocus('brigade_funnel_bar');
        const seriesItems: LegendFilterItem[] = [
          { key: 'dispatched', label: 'Відправлено', color: COLORS.dispatched },
          { key: 'hits', label: 'Влучання', color: COLORS.hits },
          { key: 'missed', label: 'Не влучання', color: COLORS.missed },
          { key: 'loss', label: 'Втрата', color: COLORS.loss },
        ];
        return (
          <div className="flex flex-col h-64 w-full">
            <div className="flex-1 min-h-0 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.brigadeList}
                  margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                  <XAxis dataKey="brigade" tick={{ fill: '#A8B8C7', fontSize: 11 }} axisLine={{ stroke: '#32404E' }} />
                  <YAxis tick={{ fill: '#8EA0B2', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip content={<TacticalTooltip />} />
                  {seriesItems.map((s) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={s.color}
                      fillOpacity={active === null || active === s.key ? 1 : 0.16}
                      radius={[2, 2, 0, 0]}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <SeriesLegendFilter
              items={seriesItems}
              activeKey={active}
              onToggle={(k) => toggleSeriesFocus('brigade_funnel_bar', k)}
              onReset={() => resetSeriesFocus('brigade_funnel_bar')}
            />
          </div>
        );
      }

      case 'brigade_accuracy_horizontal': {
        if (analytics.brigadeByAccuracy.length === 0) return renderEmpty();
        const active = getSeriesFocus('brigade_accuracy_horizontal');
        const seriesItems: LegendFilterItem[] = [
          { key: 'hitRate', label: 'Точність %', color: COLORS.hits },
          { key: 'lossRate', label: 'Частка втрат %', color: COLORS.loss },
        ];
        return (
          <div className="flex flex-col h-64 w-full">
            <div className="flex-1 min-h-0 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.brigadeByAccuracy}
                  layout="vertical"
                  margin={{ top: 8, right: 20, left: 12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#28333F" horizontal={false} />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: '#8EA0B2', fontSize: 11 }}
                    axisLine={{ stroke: '#32404E' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="brigade"
                    width={90}
                    tick={{ fill: '#DCE5DD', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<TacticalTooltip suffix="%" />} />
                  {seriesItems.map((s) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={s.color}
                      fillOpacity={active === null || active === s.key ? 1 : 0.16}
                      radius={[0, 2, 2, 0]}
                      barSize={12}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <SeriesLegendFilter
              items={seriesItems}
              activeKey={active}
              onToggle={(k) => toggleSeriesFocus('brigade_accuracy_horizontal', k)}
              onReset={() => resetSeriesFocus('brigade_accuracy_horizontal')}
            />
          </div>
        );
      }

      case 'brigade_radar': {
        if (analytics.topRadarBrigades.length === 0) return renderEmpty();
        const orderedRadarBrigades = focusedBrigade
          ? [
              ...analytics.topRadarBrigades.filter((b) => b.brigade !== focusedBrigade),
              ...analytics.topRadarBrigades.filter((b) => b.brigade === focusedBrigade),
            ]
          : analytics.topRadarBrigades;

        return (
          <div className="flex flex-col h-64 w-full">
            <div className="flex-1 min-h-0 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={analytics.radarData} outerRadius="74%">
                  <PolarGrid stroke="#2E3B48" />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: '#B8C7D6', fontSize: 11 }} />
                  <PolarRadiusAxis
                    angle={90}
                    domain={[0, 100]}
                    tick={{ fill: '#6E8091', fontSize: 9 }}
                    axisLine={false}
                  />
                  {orderedRadarBrigades.map((b) => {
                    const isFocused = focusedBrigade === b.brigade;
                    const isDimmed = focusedBrigade !== null && !isFocused;
                    return (
                      <Radar
                        key={b.brigade}
                        name={b.brigade}
                        dataKey={b.brigade}
                        stroke={b.color}
                        fill={b.color}
                        strokeOpacity={isDimmed ? 0.22 : 1}
                        fillOpacity={isFocused ? 0.38 : isDimmed ? 0.04 : 0.18}
                        strokeWidth={isFocused ? 2.5 : isDimmed ? 1.2 : 2}
                        isAnimationActive={false}
                      />
                    );
                  })}
                  <Tooltip content={<TacticalTooltip />} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <SeriesLegendFilter
              items={analytics.topRadarBrigades.map((b) => ({
                key: b.brigade,
                label: b.brigade,
                color: b.color,
              }))}
              activeKey={focusedBrigade}
              onToggle={(k) => setFocusedBrigade((prev) => (prev === k ? null : k))}
              onReset={() => setFocusedBrigade(null)}
            />
          </div>
        );
      }

      case 'mission_conversion_funnel':
        return (
          <div className="space-y-3 py-1">
            <div className="text-xs text-[#9AAAB9] flex flex-wrap items-center gap-2 border-b border-[#293440] pb-2">
              <span className="font-mono-tabular font-semibold text-[#A9DF8A]">{mission.id}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#DCE5DC] truncate max-w-[220px]" title={mission.name}>
                {mission.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[#9CC8E2]">{mission.coordinates}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#DCE5DC]">{mission.targetStatus || 'Активна'}</span>
            </div>
            <div className="space-y-3 pt-1">
              {analytics.funnelSteps.map((step, idx) => (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#CBD6E2] font-medium">
                      {idx + 1}. {step.label}
                    </span>
                    <span className="font-mono-tabular text-[#EDF2EA] font-semibold">
                      {step.value}{' '}
                      <span className="text-[#8DA0B2] font-normal">({step.subLabel})</span>
                    </span>
                  </div>
                  <div className="h-6 bg-[#141A20] border border-[#2A3541] rounded overflow-hidden">
                    <div
                      className="h-full transition-all duration-300 flex items-center justify-end pr-2 text-[10px] font-mono-tabular font-bold text-[#10161B]"
                      style={{
                        width: `${Math.max(step.value > 0 ? 8 : 0, Math.min(100, step.percent))}%`,
                        backgroundColor: step.color,
                      }}
                    >
                      {step.value > 0 && step.percent >= 18 ? `${step.percent}%` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {mission.completedAt && (
              <div className="text-[11px] text-[#8DA0B2] font-mono-tabular pt-1">
                Завершено: {mission.completedAt}
              </div>
            )}
          </div>
        );

      case 'mission_munition_effectiveness': {
        if (analytics.munitionData.length === 0) return renderEmpty();
        const active = getSeriesFocus('mission_munition_effectiveness');
        const seriesItems: LegendFilterItem[] = [
          { key: 'hits', label: 'Влучання', color: COLORS.hits },
          { key: 'missed', label: 'Не влучання', color: COLORS.missed },
          { key: 'pending', label: 'Втрата', color: COLORS.loss },
          { key: 'accuracy', label: 'Точність %', color: '#E8F5E9' },
        ];
        const lineDimmed = active !== null && active !== 'accuracy';
        const lineFocused = active === 'accuracy';
        return (
          <div className="flex flex-col h-72 w-full">
            <div className="flex-1 min-h-0 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={analytics.munitionData}
                  margin={{ top: 10, right: 16, left: -10, bottom: 10 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                  <XAxis
                    dataKey="munition"
                    tick={{ fill: '#B8C7D6', fontSize: 11 }}
                    axisLine={{ stroke: '#32404E' }}
                    interval={0}
                    angle={analytics.munitionData.length > 6 ? -20 : 0}
                    textAnchor={analytics.munitionData.length > 6 ? 'end' : 'middle'}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fill: '#8EA0B2', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: '#8AD894', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<TacticalTooltip />} />
                  <Bar
                    yAxisId="left"
                    dataKey="hits"
                    stackId="a"
                    name="Влучання"
                    fill={COLORS.hits}
                    fillOpacity={active === null || active === 'hits' ? 1 : 0.16}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="missed"
                    stackId="a"
                    name="Не влучання"
                    fill={COLORS.missed}
                    fillOpacity={active === null || active === 'missed' ? 1 : 0.16}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="pending"
                    stackId="a"
                    name="Втрата"
                    fill={COLORS.loss}
                    fillOpacity={active === null || active === 'pending' ? 1 : 0.16}
                    radius={[2, 2, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="accuracy"
                    name="Точність %"
                    unit="%"
                    stroke="#E8F5E9"
                    strokeOpacity={lineDimmed ? 0.18 : 1}
                    strokeWidth={lineFocused ? 3 : lineDimmed ? 1.5 : 2}
                    dot={
                      lineDimmed
                        ? false
                        : { r: lineFocused ? 4.5 : 3.5, fill: '#57C96B', stroke: '#161B20', strokeWidth: 1.5 }
                    }
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <SeriesLegendFilter
              items={seriesItems}
              activeKey={active}
              onToggle={(k) => toggleSeriesFocus('mission_munition_effectiveness', k)}
              onReset={() => resetSeriesFocus('mission_munition_effectiveness')}
            />
          </div>
        );
      }

      case 'period_timeline_area': {
        if (analytics.timelineData.length === 0) return renderEmpty();
        const active = getSeriesFocus('period_timeline_area');
        const areaConfigs = [
          {
            key: 'dispatched',
            label: 'Відправлено',
            color: COLORS.blue,
            fill: 'url(#gradDispatched)',
            width: 2,
            dash: undefined as string | undefined,
          },
          {
            key: 'hits',
            label: 'Влучання',
            color: COLORS.hits,
            fill: 'url(#gradHits)',
            width: 2,
            dash: undefined as string | undefined,
          },
          {
            key: 'missed',
            label: 'Не влучання',
            color: COLORS.missed,
            fill: 'transparent',
            width: 1.75,
            dash: '4 3',
          },
        ];
        const orderedAreas = active
          ? [
              ...areaConfigs.filter((a) => a.key !== active),
              ...areaConfigs.filter((a) => a.key === active),
            ]
          : areaConfigs;
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-end gap-1">
              {(
                [
                  { id: 'auto', label: `Авто (${analytics.useHourly ? 'год' : 'дні'})` },
                  { id: 'hour', label: 'По годинах' },
                  { id: 'day', label: 'По днях' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setTimelineGranularity(g.id)}
                  className={`px-2 py-0.5 rounded text-[11px] cursor-pointer transition-colors ${
                    timelineGranularity === g.id
                      ? 'bg-[#3C4936] text-[#EBF3E4] border border-[#5D7051]'
                      : 'bg-[#171E25] text-[#8FA1B2] hover:text-[#DCE6F0] border border-[#2B3744]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col h-56 w-full">
              <div className="flex-1 min-h-0 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={analytics.timelineData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="gradDispatched" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={COLORS.blue} stopOpacity={0.35} />
                        <stop offset="95%" stopColor={COLORS.blue} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="gradHits" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={COLORS.hits} stopOpacity={0.4} />
                        <stop offset="95%" stopColor={COLORS.hits} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: '#9FB0C0', fontSize: 10 }} axisLine={{ stroke: '#32404E' }} />
                    <YAxis tick={{ fill: '#8EA0B2', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<TacticalTooltip />} />
                    {orderedAreas.map((a) => {
                      const isFocused = active === a.key;
                      const isDimmed = active !== null && !isFocused;
                      return (
                        <Area
                          key={a.key}
                          type="monotone"
                          dataKey={a.key}
                          name={a.label}
                          stroke={a.color}
                          fill={a.fill}
                          strokeOpacity={isDimmed ? 0.18 : 1}
                          fillOpacity={isDimmed ? 0.08 : 1}
                          strokeWidth={isFocused ? 2.75 : isDimmed ? 1.2 : a.width}
                          strokeDasharray={a.dash}
                          isAnimationActive={false}
                        />
                      );
                    })}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                items={areaConfigs.map((a) => ({ key: a.key, label: a.label, color: a.color }))}
                activeKey={active}
                onToggle={(k) => toggleSeriesFocus('period_timeline_area', k)}
                onReset={() => resetSeriesFocus('period_timeline_area')}
              />
            </div>
          </div>
        );
      }

      case 'period_cumulative_line': {
        if (analytics.missionComparisonData.length === 0) return renderEmpty();
        const active = getSeriesFocus('period_cumulative_line');
        const seriesItems: LegendFilterItem[] = [
          { key: 'dispatched', label: 'Відправлено', color: COLORS.dispatched },
          { key: 'loss', label: 'Втрата', color: COLORS.loss },
          { key: 'lossRate', label: 'Втрати %', color: '#F4C2C2' },
        ];
        const lineDimmed = active !== null && active !== 'lossRate';
        const lineFocused = active === 'lossRate';
        const ratioLabel =
          analytics.totalLoss > 0
            ? `${(analytics.totals.dispatched / analytics.totalLoss).toFixed(1)} : 1`
            : analytics.totals.dispatched > 0
            ? 'без втрат'
            : '—';
        return (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#91A2B2]">
              <span>
                Вильотів:{' '}
                <strong className="font-mono-tabular text-[#D8E5C8]">
                  {analytics.totals.dispatched}
                </strong>{' '}
                · Втрат:{' '}
                <strong className="font-mono-tabular text-[#E88B8B]">
                  {analytics.totalLoss}
                </strong>{' '}
                <span className="font-mono-tabular text-[#7F91A3]">({analytics.lossRate}%)</span>
              </span>
              <span>
                Відношення:{' '}
                <strong className="font-mono-tabular text-[#E8EFE4]">{ratioLabel}</strong>
              </span>
            </div>
            <div className="flex flex-col h-48 w-full">
              <div className="flex-1 min-h-0 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={analytics.missionComparisonData}
                    margin={{ top: 6, right: 8, left: -16, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                    <XAxis
                      dataKey="id"
                      tick={{ fill: '#A9DF8A', fontSize: 10 }}
                      axisLine={{ stroke: '#32404E' }}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#8EA0B2', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fill: '#E88B8B', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<TacticalTooltip />} />
                    <Bar
                      yAxisId="left"
                      dataKey="dispatched"
                      name="Відправлено"
                      fill={COLORS.dispatched}
                      fillOpacity={active === null || active === 'dispatched' ? 1 : 0.16}
                      radius={[2, 2, 0, 0]}
                      barSize={14}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="loss"
                      name="Втрата"
                      fill={COLORS.loss}
                      fillOpacity={active === null || active === 'loss' ? 1 : 0.16}
                      radius={[2, 2, 0, 0]}
                      barSize={14}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="lossRate"
                      name="Втрати %"
                      unit="%"
                      stroke="#F4C2C2"
                      strokeOpacity={lineDimmed ? 0.18 : 1}
                      strokeWidth={lineFocused ? 2.75 : lineDimmed ? 1.2 : 2}
                      dot={
                        lineDimmed
                          ? false
                          : { r: lineFocused ? 3.5 : 2.5, fill: COLORS.loss, stroke: '#161B20', strokeWidth: 1.5 }
                      }
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                compact
                items={seriesItems}
                activeKey={active}
                onToggle={(k) => toggleSeriesFocus('period_cumulative_line', k)}
                onReset={() => resetSeriesFocus('period_cumulative_line')}
              />
            </div>
          </div>
        );
      }

      case 'period_hourly_heatmap': {
        const active = getSeriesFocus('period_hourly_heatmap');
        const seriesItems: LegendFilterItem[] = [
          { key: 'events', label: 'Подій у журналі', color: '#4E6D8A' },
          { key: 'dispatched', label: 'Відправлено', color: COLORS.dispatched },
          { key: 'hits', label: 'Влучань', color: COLORS.hits },
        ];
        return (
          <div className="space-y-2">
            <div className="text-xs text-[#90A2B3] flex flex-wrap items-center gap-2">
              <span>Пікова година:</span>
              <span className="font-mono-tabular font-semibold text-[#E8EFE4]">
                {analytics.peakHour.label}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Подій: <strong className="font-mono-tabular text-[#D0DBE5]">{analytics.peakHour.events}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Відправлено: <strong className="font-mono-tabular text-[#B5CC97]">{analytics.peakHour.dispatched}</strong>
              </span>
            </div>
            <div className="flex flex-col h-56 w-full">
              <div className="flex-1 min-h-0 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.hourlyHeatmap}
                    margin={{ top: 6, right: 8, left: -16, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                    <XAxis dataKey="hour" tick={{ fill: '#90A2B3', fontSize: 10 }} axisLine={{ stroke: '#32404E' }} />
                    <YAxis tick={{ fill: '#8EA0B2', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<TacticalTooltip />} />
                    {seriesItems.map((s) => (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        name={s.label}
                        fill={s.color}
                        fillOpacity={active === null || active === s.key ? 1 : 0.16}
                        radius={[2, 2, 0, 0]}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                items={seriesItems}
                activeKey={active}
                onToggle={(k) => toggleSeriesFocus('period_hourly_heatmap', k)}
                onReset={() => resetSeriesFocus('period_hourly_heatmap')}
              />
            </div>
          </div>
        );
      }

      case 'center_loss_dynamics': {
        if (analytics.timelineData.length === 0) return renderEmpty();
        const active = getSeriesFocus('center_loss_dynamics');
        const seriesItems: LegendFilterItem[] = [
          { key: 'loss', label: 'Втрата (шт.)', color: COLORS.loss },
          { key: 'lossRate', label: 'Частка втрат %', color: '#F4C2C2' },
        ];
        const lineDimmed = active !== null && active !== 'lossRate';
        const lineFocused = active === 'lossRate';
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#91A2B2]">
              <span>
                Усього втрат:{' '}
                <strong className="font-mono-tabular text-[#E88B8B]">{analytics.totalLoss}</strong>{' '}
                <span className="font-mono-tabular text-[#7F91A3]">({analytics.lossRate}%)</span>
              </span>
              <span className="text-[11px] text-[#7F91A3]">
                Крок: {analytics.useHourly ? 'по годинах' : 'по днях'}
              </span>
            </div>
            <div className="flex flex-col h-56 w-full">
              <div className="flex-1 min-h-0 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={analytics.timelineData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: '#9FB0C0', fontSize: 10 }} axisLine={{ stroke: '#32404E' }} />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#8EA0B2', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fill: '#E88B8B', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<TacticalTooltip />} />
                    <Bar
                      yAxisId="left"
                      dataKey="loss"
                      name="Втрата (шт.)"
                      fill={COLORS.loss}
                      fillOpacity={active === null || active === 'loss' ? 1 : 0.16}
                      radius={[2, 2, 0, 0]}
                      barSize={18}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="lossRate"
                      name="Частка втрат %"
                      unit="%"
                      stroke="#F4C2C2"
                      strokeOpacity={lineDimmed ? 0.18 : 1}
                      strokeWidth={lineFocused ? 3 : lineDimmed ? 1.5 : 2}
                      dot={
                        lineDimmed
                          ? false
                          : { r: lineFocused ? 4 : 3, fill: COLORS.loss, stroke: '#161B20', strokeWidth: 1.5 }
                      }
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                items={seriesItems}
                activeKey={active}
                onToggle={(k) => toggleSeriesFocus('center_loss_dynamics', k)}
                onReset={() => resetSeriesFocus('center_loss_dynamics')}
              />
            </div>
          </div>
        );
      }

      case 'center_sector_load': {
        if (analytics.sectorLoadData.length === 0) return renderEmpty();
        const active = getSeriesFocus('center_sector_load');
        const seriesItems: LegendFilterItem[] = [
          { key: 'dispatched', label: 'Відправлено', color: COLORS.dispatched },
          { key: 'hits', label: 'Влучання', color: COLORS.hits },
          { key: 'loss', label: 'Втрата', color: COLORS.loss },
        ];
        return (
          <div className="flex flex-col h-64 w-full">
            <div className="flex-1 min-h-0 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.sectorLoadData}
                  layout="vertical"
                  margin={{ top: 6, right: 18, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#28333F" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fill: '#8EA0B2', fontSize: 11 }}
                    axisLine={{ stroke: '#32404E' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="sector"
                    width={105}
                    tick={{ fill: '#DCE5DD', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<TacticalTooltip />} />
                  {seriesItems.map((s) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={s.color}
                      fillOpacity={active === null || active === s.key ? 1 : 0.16}
                      radius={[0, 2, 2, 0]}
                      barSize={10}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <SeriesLegendFilter
              items={seriesItems}
              activeKey={active}
              onToggle={(k) => toggleSeriesFocus('center_sector_load', k)}
              onReset={() => resetSeriesFocus('center_sector_load')}
            />
          </div>
        );
      }

      case 'center_corrections_audit': {
        if (analytics.totals.records === 0 && analytics.totalCorrectionEvents === 0) {
          return renderEmpty();
        }
        const active = getSeriesFocus('center_corrections_audit');
        return (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center min-h-[16rem]">
            <div className="sm:col-span-5 h-56 flex flex-col items-center">
              <div className="text-[11px] text-[#97A8B9] mb-1">
                Коригованих записів: {analytics.correctionRate}% ({analytics.correctedSortiesCount}/{analytics.totals.records})
              </div>
              <div className="flex-1 w-full min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.correctionsDonut}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="52%"
                      outerRadius="80%"
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {analytics.correctionsDonut.map((entry, idx) => {
                        const isFocused = active === entry.name;
                        const isDimmed = active !== null && !isFocused;
                        return (
                          <Cell
                            key={idx}
                            fill={entry.color}
                            fillOpacity={isDimmed ? 0.18 : 1}
                            stroke={isFocused ? '#F1F7EC' : 'none'}
                            strokeWidth={isFocused ? 1.5 : 0}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip content={<TacticalTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="w-full">
                <SeriesLegendFilter
                  compact
                  items={analytics.correctionsDonut.map((entry) => ({
                    key: entry.name,
                    label: entry.name,
                    color: entry.color,
                  }))}
                  activeKey={active}
                  onToggle={(k) => toggleSeriesFocus('center_corrections_audit', k)}
                  onReset={() => resetSeriesFocus('center_corrections_audit')}
                />
              </div>
            </div>
            <div className="sm:col-span-7 space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-[#90A2B3] border-b border-[#2A3541] pb-1">
                <span>Подій списання у журналі</span>
                <span className="font-mono-tabular font-semibold text-[#F0B482]">
                  {analytics.totalCorrectionEvents}
                </span>
              </div>
              {analytics.correctionsTable.length === 0 ? (
                <div className="py-8 text-center text-[11px] text-[#7D91A3] border border-dashed border-[#2B3743] rounded">
                  Коригувань за обраний період не зафіксовано.
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto border border-[#2A3541] rounded">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-[#161C22] text-[#8DA0B2] sticky top-0">
                      <tr>
                        <th className="py-1.5 px-2.5 font-medium">Бригада</th>
                        <th className="py-1.5 px-2.5 text-right font-medium">Записів БД</th>
                        <th className="py-1.5 px-2.5 text-right font-medium">Списань</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#25303A]">
                      {analytics.correctionsTable.map((r) => (
                        <tr key={r.brigade} className="hover:bg-[#1E2730]">
                          <td className="py-1.5 px-2.5 text-[#DCE6EE] font-medium truncate max-w-[130px]">
                            {r.brigade}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono-tabular text-[#E8A86B]">
                            {r.correctedSorties}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono-tabular text-[#D0DBE5]">
                            {r.correctionEvents}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'center_mission_tempo': {
        if (analytics.missionTempoData.length === 0) return renderEmpty();
        const active = getSeriesFocus('center_mission_tempo');
        const seriesItems: LegendFilterItem[] = [
          { key: 'brigades', label: 'Бригад у місії', color: COLORS.blue },
          { key: 'reactionMin', label: 'Реакція (хв)', color: COLORS.missed },
        ];
        return (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center h-64">
            <div className="sm:col-span-8 h-52 sm:h-full flex flex-col">
              <div className="flex-1 min-h-0 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.missionTempoData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                    <XAxis dataKey="id" tick={{ fill: '#A9DF8A', fontSize: 10 }} axisLine={{ stroke: '#32404E' }} />
                    <YAxis tick={{ fill: '#8EA0B2', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<TacticalTooltip />} />
                    {seriesItems.map((s) => (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        name={s.label}
                        fill={s.color}
                        fillOpacity={active === null || active === s.key ? 1 : 0.16}
                        radius={[2, 2, 0, 0]}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                compact
                items={seriesItems}
                activeKey={active}
                onToggle={(k) => toggleSeriesFocus('center_mission_tempo', k)}
                onReset={() => resetSeriesFocus('center_mission_tempo')}
              />
            </div>
            <div className="sm:col-span-4 space-y-2 text-xs">
              <div className="bg-[#161C22] border border-[#2B3743] rounded p-2.5">
                <div className="text-[11px] text-[#8FA1B2]">Усього місій</div>
                <div className="font-mono-tabular text-base font-bold text-[#E8EFE4] mt-0.5">
                  {analytics.missionComparisonData.length}
                </div>
              </div>
              <div className="bg-[#161C22] border border-[#2B3743] rounded p-2.5">
                <div className="text-[11px] text-[#8FA1B2]">Середньо бригад / місію</div>
                <div className="font-mono-tabular text-base font-bold text-[#8EC3E6] mt-0.5">
                  {analytics.avgBrigadesPerMission}
                </div>
              </div>
              <div className="bg-[#161C22] border border-[#2B3743] rounded p-2.5">
                <div className="text-[11px] text-[#8FA1B2]">Середня реакція до влуч.</div>
                <div className="font-mono-tabular text-base font-bold text-[#E8BE62] mt-0.5">
                  {analytics.avgReactionMin !== null ? `${analytics.avgReactionMin} хв` : '—'}
                </div>
              </div>
            </div>
          </div>
        );
      }

      case 'mission_comparison': {
        if (analytics.totals.records === 0) return renderEmpty();
        const activeBar = getSeriesFocus('mission_comparison_bar');
        const activePie = getSeriesFocus('mission_comparison_pie');
        const barSeries: LegendFilterItem[] = [
          { key: 'dispatched', label: 'Відправлено', color: COLORS.dispatched },
          { key: 'hits', label: 'Влучання', color: COLORS.hits },
          { key: 'missed', label: 'Не влучання', color: COLORS.missed },
        ];
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-64">
            <div className="flex flex-col min-h-0">
              <div className="text-[11px] text-[#97A8B9] mb-1 text-center">Показники по місіях</div>
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.missionComparisonData}
                    margin={{ top: 6, right: 8, left: -18, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#28333F" vertical={false} />
                    <XAxis dataKey="id" tick={{ fill: '#A9DF8A', fontSize: 10 }} axisLine={{ stroke: '#32404E' }} />
                    <YAxis tick={{ fill: '#8EA0B2', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<TacticalTooltip />} />
                    {barSeries.map((s) => (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        name={s.label}
                        fill={s.color}
                        fillOpacity={activeBar === null || activeBar === s.key ? 1 : 0.16}
                        radius={[2, 2, 0, 0]}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                compact
                items={barSeries}
                activeKey={activeBar}
                onToggle={(k) => toggleSeriesFocus('mission_comparison_bar', k)}
                onReset={() => resetSeriesFocus('mission_comparison_bar')}
              />
            </div>

            <div className="flex flex-col min-h-0">
              <div className="text-[11px] text-[#97A8B9] mb-1 text-center">
                Статуси місій ({analytics.missionComparisonData.length})
              </div>
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.outcomeData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="48%"
                      outerRadius="78%"
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {analytics.outcomeData.map((entry, idx) => {
                        const isFocused = activePie === entry.name;
                        const isDimmed = activePie !== null && !isFocused;
                        return (
                          <Cell
                            key={idx}
                            fill={COLORS.outcomes[idx % COLORS.outcomes.length]}
                            fillOpacity={isDimmed ? 0.18 : 1}
                            stroke={isFocused ? '#F1F7EC' : 'none'}
                            strokeWidth={isFocused ? 1.5 : 0}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip content={<TacticalTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <SeriesLegendFilter
                compact
                items={analytics.outcomeData.map((entry, idx) => ({
                  key: entry.name,
                  label: entry.name,
                  color: COLORS.outcomes[idx % COLORS.outcomes.length],
                }))}
                activeKey={activePie}
                onToggle={(k) => toggleSeriesFocus('mission_comparison_pie', k)}
                onReset={() => resetSeriesFocus('mission_comparison_pie')}
              />
            </div>
          </div>
        );
      }

      case 'brigade_table':
        if (analytics.brigadeList.length === 0) return renderEmpty();
        return (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#181F26] text-[#98A7B6] border-b border-[#313D4A]">
                  <th className="py-2.5 px-3 font-semibold">Бригада</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Записів</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Відправлено</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Влучань</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Не влучань</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Втрата</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Втрати %</th>
                  <th className="py-2.5 px-3 text-right font-semibold">БК</th>
                  <th className="py-2.5 px-3 font-semibold min-w-[140px]">Точність</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#28333E]">
                {analytics.brigadeList.map((row) => (
                  <tr key={row.brigade} className="hover:bg-[#222B34] transition-colors">
                    <td className="py-2 px-3 font-semibold text-[#E6ECE2] whitespace-nowrap">
                      {row.brigade}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-[#B6C4D2]">
                      {row.records}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-[#D0DBE5]">
                      {row.dispatched}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular font-semibold text-[#84D68E]">
                      {row.hits}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular font-semibold text-[#E2B46D]">
                      {row.missed}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono-tabular font-semibold ${
                        row.loss > 0 ? 'text-[#E88B8B]' : 'text-[#7F91A3]'
                      }`}
                    >
                      {row.loss}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono-tabular ${
                        row.lossRate > 0 ? 'text-[#E88B8B]' : 'text-[#7F91A3]'
                      }`}
                    >
                      {row.lossRate}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-[#CBD6E2]">
                      {row.ammo}
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-[#141A20] border border-[#2B3744] rounded overflow-hidden">
                          <div
                            className="h-full bg-[#57C96B]"
                            style={{ width: `${Math.min(100, row.hitRate)}%` }}
                          />
                        </div>
                        <span className="font-mono-tabular text-[#D8E8DA] w-9 text-right">
                          {row.hitRate}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Control Bar */}
      <section className="tactical-slate-panel rounded px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-[#E6ECE2] uppercase">
              Статистика та аналітика
            </h2>
            <div className="text-xs text-[#91A2B2] mt-0.5 flex flex-wrap items-center gap-2">
              <span>Вильотів у вибірці: {filteredSorties.length}</span>
              <span aria-hidden="true">·</span>
              <span>Подій: {filteredEvents.length}</span>
              <span aria-hidden="true">·</span>
              <span>
                Віджетів: {visibleWidgets.length} з {layout.length}
              </span>
              {hiddenCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#D9B664]">Приховано: {hiddenCount}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scenarioFeedback && (
              <span className="text-[11px] text-[#9EDB97] font-medium px-2 py-1 rounded bg-[#1E2C20] border border-[#3E5C40]">
                {scenarioFeedback}
              </span>
            )}

            {/* Quick Saved Scenario Selector */}
            <div className="flex items-center gap-1">
              <Bookmark className="w-3.5 h-3.5 text-[#8EA0B2] shrink-0 hidden sm:inline" />
              <select
                value={activeScenarioId}
                onChange={(e) => handleApplyScenario(e.target.value)}
                aria-label="Сценарій сторінки аналітики"
                title="Вибрати збережений сценарій налаштування"
                className={`px-2 py-1.5 rounded text-xs font-medium max-w-[190px] truncate cursor-pointer outline-none transition-colors ${
                  activeScenarioId
                    ? 'bg-[#2C3D4E] text-[#E6F1FA] border border-[#4E6B87]'
                    : 'bg-[#192027] text-[#9EB0C0] hover:text-[#E2EAF0] border border-[#2B3743]'
                }`}
              >
                <option value="" className="bg-[#192027] text-[#E6F1FA]">
                  {scenarios.length > 0 ? `Сценарії (${scenarios.length})` : 'Сценарії (0)'}
                </option>
                {scenarios.map((sc) => (
                  <option key={sc.id} value={sc.id} className="bg-[#192027] text-[#E6F1FA]">
                    {sc.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const active = scenarios.find((s) => s.id === activeScenarioId);
                  setScenarioNameDraft(active ? active.name : '');
                  setIsSavingScenario((v) => !v);
                }}
                title="Зберегти поточний сценарій налаштування сторінки"
                className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                  isSavingScenario
                    ? 'bg-[#3A4A35] border border-[#6A835F] text-[#EFF6EA]'
                    : 'bg-[#1C242B] hover:bg-[#27333E] border border-[#344454] text-[#CBD6E2]'
                }`}
              >
                <Save className="w-3.5 h-3.5 text-[#96AD7A]" />
                <span className="hidden sm:inline">Зберегти сценарій</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsEditing((v) => !v)}
              className={`px-3.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                isEditing
                  ? 'tactical-btn-olive'
                  : 'bg-[#25313D] hover:bg-[#31404F] border border-[#45586C] text-[#E4EEF7]'
              }`}
            >
              {isEditing ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Завершити редакцію</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Редакція вкладки Статистика</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Inline Save Scenario Bar */}
        {isSavingScenario && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#2C3743] text-xs">
            <span className="text-[#A8B8C7] font-medium">Назва сценарію:</span>
            <input
              type="text"
              value={scenarioNameDraft}
              onChange={(e) => setScenarioNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveNewScenario();
                if (e.key === 'Escape') setIsSavingScenario(false);
              }}
              placeholder="Напр.: Широкий екран 4 кол. / Штабна нарада"
              maxLength={60}
              autoFocus
              className="tactical-input rounded px-2.5 py-1 text-xs flex-1 min-w-[220px] max-w-[340px]"
            />
            <button
              type="button"
              disabled={!scenarioNameDraft.trim()}
              onClick={handleSaveNewScenario}
              className="tactical-btn-olive px-3 py-1 rounded text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Зберегти</span>
            </button>
            {activeScenarioId && (
              <button
                type="button"
                onClick={() => {
                  handleOverwriteActiveScenario();
                  setIsSavingScenario(false);
                }}
                className="px-2.5 py-1 rounded bg-[#25313D] hover:bg-[#31404F] border border-[#45586C] text-[#DCE6F0] cursor-pointer"
              >
                Оновити поточний
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsSavingScenario(false)}
              className="px-2 py-1 rounded bg-[#192027] hover:bg-[#242E38] border border-[#2F3B47] text-[#95A7B8] cursor-pointer"
            >
              Скасувати
            </button>
            <span className="text-[11px] text-[#7E90A2]">
              Зберігає порядок, видимість, ширину (1/4–1/1) та активні фільтри.
            </span>
          </div>
        )}

        {/* Interactive Filter Row: Direction + Period */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#2C3743]">
          {/* Directions */}
          <div className="flex items-center gap-1 flex-wrap">
            {CATEGORY_META.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  categoryFilter === cat.id
                    ? 'bg-[#425039] text-[#EFF5EA] border border-[#677A56]'
                    : 'bg-[#192027] text-[#9EB0C0] hover:text-[#E2EAF0] border border-[#2B3743]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Mission ID Filter + Period Presets */}
          <div className="flex items-center gap-1 flex-wrap">
            <div className="flex items-center gap-1 mr-1">
              <Crosshair className="w-3.5 h-3.5 text-[#8EA0B2] shrink-0" />
              <select
                value={missionFilter}
                onChange={(e) => {
                  setMissionFilter(e.target.value);
                  setFocusedBrigade(null);
                }}
                aria-label="Фільтр за ID місії"
                title="Фільтр за ID місії"
                className={`px-2 py-1 rounded text-xs font-medium max-w-[200px] truncate cursor-pointer outline-none transition-colors ${
                  missionFilter !== 'all'
                    ? 'bg-[#2C3D4E] text-[#E6F1FA] border border-[#4E6B87]'
                    : 'bg-[#192027] text-[#95A7B8] hover:text-[#DCE6F0] border border-[#2B3743]'
                }`}
              >
                <option value="all" className="bg-[#192027] text-[#E6F1FA]">
                  Усі місії (ID)
                </option>
                {missionOptions.items.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-[#192027] text-[#E6F1FA]">
                    {opt.id}
                    {opt.name ? ` · ${opt.name}` : ''}
                    {opt.count > 0 ? ` (${opt.count})` : ''}
                  </option>
                ))}
                {missionOptions.hasUnassigned && (
                  <option value="__none__" className="bg-[#192027] text-[#E6F1FA]">
                    Без ID місії
                  </option>
                )}
              </select>
              {missionFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setMissionFilter('all');
                    setFocusedBrigade(null);
                  }}
                  title="Скинути фільтр місії"
                  aria-label="Скинути фільтр місії"
                  className="p-1 rounded bg-[#192027] hover:bg-[#2C3D4E] border border-[#2B3743] text-[#95A7B8] hover:text-[#E6F1FA] cursor-pointer transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <span className="h-4 w-px bg-[#2C3743] mx-1 hidden sm:inline-block" aria-hidden="true" />
            <Calendar className="w-3.5 h-3.5 text-[#8EA0B2] mr-1 hidden sm:inline" />
            {(
              [
                { id: 'today', label: 'Сьогодні' },
                { id: '24h', label: '24 год' },
                { id: '7d', label: '7 днів' },
                { id: '30d', label: '30 днів' },
                { id: 'all', label: 'Весь час' },
                { id: 'custom', label: 'Період' },
              ] as Array<{ id: PeriodPreset; label: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodPreset(p.id)}
                className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  periodPreset === p.id
                    ? 'bg-[#2C3D4E] text-[#E6F1FA] border border-[#4E6B87]'
                    : 'bg-[#192027] text-[#95A7B8] hover:text-[#DCE6F0] border border-[#2B3743]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {periodPreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
            <span className="text-[#91A2B2]">Від:</span>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="tactical-input rounded px-2 py-1 text-xs font-mono-tabular"
            />
            <span className="text-[#91A2B2]">До:</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="tactical-input rounded px-2 py-1 text-xs font-mono-tabular"
            />
          </div>
        )}
      </section>

      {/* Edit Mode Drawer: Toggle Visibility / Reset / Drag hint */}
      {isEditing && (
        <section className="tactical-panel rounded px-4 py-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#475442] pb-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#EDF3E7]">
                Режим редагування діаграм
              </h3>
              <p className="text-[11px] text-[#BCC9B4] mt-0.5">
                Вмикайте або вимикайте потрібні діаграми, перетягуйте картки мишею за ручку або
                змінюйте їх ширину (1/4, 1/3, 1/2, 1/1). Макет зберігається автоматично.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 mr-1 bg-[#18201B] border border-[#3A4737] rounded p-0.5">
                <span className="text-[10px] text-[#9EB297] px-1.5 hidden sm:inline">Сітка:</span>
                {(
                  [
                    { cols: 2 as const, label: '2 кол.', icon: Columns2 },
                    { cols: 3 as const, label: '3 кол.', icon: Columns3 },
                    { cols: 4 as const, label: '4 кол.', icon: Columns4 },
                  ]
                ).map(({ cols, label, icon: Icon }) => (
                  <button
                    key={cols}
                    type="button"
                    onClick={() => applyGridColumns(cols)}
                    title={`Розмістити діаграми у ${cols} колонки`}
                    className="px-2 py-0.5 rounded bg-[#232D24] hover:bg-[#324231] border border-[#495B46] text-[11px] text-[#E2ECE0] flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Icon className="w-3 h-3 text-[#9BC28D]" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={showAllWidgets}
                className="px-2.5 py-1 rounded bg-[#2A3528] hover:bg-[#354432] border border-[#586A50] text-xs text-[#E4EEDF] flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Увімкнути всі</span>
              </button>
              <button
                type="button"
                onClick={resetLayout}
                className="px-2.5 py-1 rounded bg-[#232C25] hover:bg-[#303C32] border border-[#4D5D48] text-xs text-[#D5E0CE] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Скинути порядок</span>
              </button>
            </div>
          </div>

          {scenarios.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[#3A4737]">
              <span className="text-[11px] font-semibold text-[#B7C9A8] mr-1">
                Збережені сценарії:
              </span>
              {scenarios.map((sc) => {
                const isActive = activeScenarioId === sc.id;
                const isConfirming = confirmDeleteScenarioId === sc.id;
                return (
                  <div
                    key={sc.id}
                    className={`inline-flex items-center rounded border text-[11px] overflow-hidden ${
                      isActive
                        ? 'bg-[#2E3E2C] border-[#78A66B] text-[#F1F7EC]'
                        : 'bg-[#18201B] border-[#3A4737] text-[#C8D6C3]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyScenario(sc.id)}
                      className="px-2 py-0.5 hover:bg-white/5 cursor-pointer flex items-center gap-1"
                      title={`Застосувати сценарій «${sc.name}»`}
                    >
                      <Bookmark className="w-3 h-3 text-[#96AD7A]" />
                      <span className="max-w-[160px] truncate">{sc.name}</span>
                    </button>
                    {isConfirming ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteScenario(sc.id)}
                        className="px-1.5 py-0.5 bg-[#5A292C] hover:bg-[#703337] text-[#FBD2D2] border-l border-[#7D4144] cursor-pointer text-[10px] font-semibold"
                        title="Підтвердити видалення"
                      >
                        Видалити?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteScenarioId(sc.id)}
                        className="px-1.5 py-0.5 hover:bg-[#3A2527] text-[#8FA191] hover:text-[#F09999] border-l border-[#334031] cursor-pointer"
                        title={`Видалити сценарій «${sc.name}»`}
                        aria-label={`Видалити сценарій ${sc.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {(['brigades', 'center', 'mission', 'period'] as const).map((group) => {
              const items = WIDGET_CATALOG.filter((w) => w.category === group);
              return (
                <div
                  key={group}
                  className="bg-[#1B221D]/80 border border-[#3E4B3B] rounded p-2.5 space-y-1.5"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#B7C9A8] pb-1 border-b border-[#313D30]">
                    {CATEGORY_TITLES[group]}
                  </div>
                  {items.map((meta) => {
                    const state = layout.find((it) => it.id === meta.id);
                    const isOn = Boolean(state?.visible);
                    return (
                      <button
                        key={meta.id}
                        type="button"
                        onClick={() => toggleWidgetVisible(meta.id)}
                        className={`w-full px-2 py-1.5 rounded text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isOn
                            ? 'bg-[#2E3C2B] text-[#EFF6EA] border border-[#5D7352]'
                            : 'bg-[#161B1A] text-[#83928A] hover:text-[#BFCBC2] border border-[#28312B]'
                        }`}
                      >
                        <span className="truncate" title={meta.title}>
                          {meta.title}
                        </span>
                        {isOn ? (
                          <Eye className="w-3.5 h-3.5 text-[#89DC8F] shrink-0" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-[#6A7870] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Draggable / Customizable Charts Grid */}
      {visibleWidgets.length === 0 ? (
        <div className="tactical-slate-panel rounded p-10 text-center space-y-3">
          <p className="text-sm text-[#A2B3C4]">
            У цьому напрямку немає увімкнених діаграм.
          </p>
          <button
            type="button"
            onClick={() => {
              showAllWidgets();
              setCategoryFilter('all');
            }}
            className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer"
          >
            Показати всі діаграми
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {visibleWidgets.map((item, visibleIdx) => {
            const meta = META_BY_ID.get(item.id);
            if (!meta) return null;
            const isDragged = draggedId === item.id;
            const isDropTarget = dragOverId === item.id && draggedId !== item.id;
            const colClass = SPAN_COL_CLASSES[item.span] || 'lg:col-span-6';

            return (
              <article
                key={item.id}
                draggable={isEditing}
                onDragStart={(e) => {
                  if (!isEditing) return;
                  setDraggedId(item.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', item.id);
                }}
                onDragOver={(e) => {
                  if (!isEditing || !draggedId || draggedId === item.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverId !== item.id) setDragOverId(item.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === item.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  if (!isEditing) return;
                  e.preventDefault();
                  const source = (e.dataTransfer.getData('text/plain') as WidgetId) || draggedId;
                  if (source && META_BY_ID.has(source)) {
                    reorderByDrop(source, item.id);
                  }
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                className={`${colClass} min-w-0 tactical-slate-panel rounded flex flex-col transition-all ${
                  isEditing ? 'ring-1 ring-[#5A6E4E]/70' : ''
                } ${isDragged ? 'opacity-45 scale-[0.99]' : ''} ${
                  isDropTarget ? 'ring-2 ring-[#88B86A] bg-[#222D28]' : ''
                }`}
              >
                <header className="px-4 py-2.5 border-b border-[#2F3B47] flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {isEditing && (
                      <span
                        title="Перетягніть для зміни порядку"
                        className="mt-0.5 text-[#96AD7A] cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-semibold text-[#E8EFE4] leading-snug truncate">
                        {meta.title}
                      </h3>
                      <div className="text-[11px] text-[#8A9CAD] mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>{CATEGORY_TITLES[meta.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{meta.chartType}</span>
                        <span className="hidden sm:inline" aria-hidden="true">
                          ·
                        </span>
                        <span className="hidden sm:inline truncate">{meta.subtitle}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      draggable={false}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveInfoWidgetId(item.id);
                      }}
                      title="Детальна інформація про джерела даних, формулу та важливість"
                      className="px-2 py-1 rounded bg-[#1C242B] hover:bg-[#27333E] border border-[#32404D] hover:border-[#4D6173] text-[10px] font-medium text-[#A9BACB] hover:text-[#E6EFE4] flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Info className="w-3 h-3 text-[#88A579]" />
                      <span>Детально</span>
                    </button>

                    {isEditing && (
                      <>
                        <button
                          type="button"
                          disabled={visibleIdx === 0}
                          onClick={() => moveWidget(item.id, -1)}
                          title="Перемістити раніше"
                          className="p-1 rounded bg-[#1C242B] hover:bg-[#2B3743] border border-[#364452] text-[#C5D3E0] disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={visibleIdx === visibleWidgets.length - 1}
                          onClick={() => moveWidget(item.id, 1)}
                          title="Перемістити далі"
                          className="p-1 rounded bg-[#1C242B] hover:bg-[#2B3743] border border-[#364452] text-[#C5D3E0] disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleWidgetSpan(item.id)}
                          title={`Ширина: ${SPAN_LABELS[item.span]} · натисніть для перемикання (${SPAN_LABELS[SPAN_ORDER[(SPAN_ORDER.indexOf(item.span) + 1) % SPAN_ORDER.length]]})`}
                          className="px-1.5 py-1 rounded bg-[#1C242B] hover:bg-[#2B3743] border border-[#364452] text-[#B7C9A5] cursor-pointer flex items-center gap-1 text-[10px] font-mono-tabular font-semibold"
                        >
                          {item.span === 'quarter' ? (
                            <Columns4 className="w-3.5 h-3.5" />
                          ) : item.span === 'third' ? (
                            <Columns3 className="w-3.5 h-3.5" />
                          ) : item.span === 'half' ? (
                            <Columns2 className="w-3.5 h-3.5" />
                          ) : (
                            <Maximize2 className="w-3.5 h-3.5" />
                          )}
                          <span>{SPAN_LABELS[item.span]}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleWidgetVisible(item.id)}
                          title="Приховати діаграму"
                          className="p-1 rounded bg-[#1C242B] hover:bg-[#3A2527] border border-[#364452] hover:border-[#784346] text-[#B6C3D0] hover:text-[#F09999] cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </header>

                <div className="p-4 flex-1 min-w-0">{renderWidgetBody(item.id)}</div>
              </article>
            );
          })}
        </div>
      )}

      {activeInfoWidgetId && (() => {
        const infoMeta = META_BY_ID.get(activeInfoWidgetId);
        const infoDetails = WIDGET_DETAILS[activeInfoWidgetId];
        if (!infoMeta || !infoDetails) return null;
        return (
          <div
            {...infoBackdropProps}
            className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chart-info-modal-title"
          >
            <div
              ref={infoDialogRef}
              className="tactical-slate-panel rounded-md w-full max-w-lg overflow-hidden shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#323E4B]">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#8DA0B2]">
                    <Info className="w-3.5 h-3.5 text-[#90B77D] shrink-0" />
                    <span>{CATEGORY_TITLES[infoMeta.category]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{infoMeta.chartType}</span>
                  </div>
                  <h3
                    id="chart-info-modal-title"
                    className="text-sm font-semibold text-[#E8EFE4] mt-0.5 leading-snug"
                  >
                    {infoMeta.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeInfoModal}
                  aria-label="Закрити"
                  className="p-1.5 rounded hover:bg-[#2B3642] text-[#A2B1C0] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3.5 text-xs max-h-[75vh] overflow-y-auto">
                <section className="space-y-1.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#9EB2C5]">
                    Джерела даних
                  </h4>
                  <ul className="space-y-1 text-[#CFDCE7] leading-relaxed list-disc pl-4">
                    {infoDetails.sources.map((src, idx) => (
                      <li key={idx}>{src}</li>
                    ))}
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#9EB2C5]">
                    Формула та методика розрахунку
                  </h4>
                  <div className="bg-[#141B21] border border-[#2D3945] rounded p-2.5 space-y-1 font-mono-tabular text-[11px] text-[#B8D7A8]">
                    {infoDetails.formulas.map((f, idx) => (
                      <div key={idx} className="leading-relaxed">
                        {f}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="space-y-1.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#9EB2C5]">
                    Цінність та практичне значення
                  </h4>
                  <p className="text-[#D4E0EA] leading-relaxed bg-[#1A2229] border border-[#2E3A46] rounded p-2.5">
                    {infoDetails.importance}
                  </p>
                </section>
              </div>

              <div className="px-4 py-2.5 border-t border-[#2E3A46] bg-[#182027] flex justify-end">
                <button
                  type="button"
                  onClick={closeInfoModal}
                  className="px-3 py-1.5 rounded bg-[#27333F] hover:bg-[#324150] border border-[#425466] text-xs font-medium text-[#E2ECF5] cursor-pointer"
                >
                  Зрозуміло
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
