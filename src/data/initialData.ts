import { ChannelStatus, EventLogEntry, MissionConfig, SortieRecord } from '../types';
import { formatDateTimeUa, formatDateUa, formatTimeUa } from '../utils/time';

export const DEFAULT_MISSION: MissionConfig = {
  id: 'EVT-003',
  name: 'Колективне ураження позиції',
  coordinates: '37T CP 29261 03443',
  locked: true,
  targetStatus: 'Активна',
};

export const DEFAULT_BRIGADES = [
  '161 ОМБр',
  '31 ОМБр',
  '47 ОМБр',
  '93 ОМБр',
  '59 ОМПБр',
];

export const DEFAULT_CREWS = [
  'Пілот 1 (Сокіл)',
  'Пілот 2 (Беркут)',
  'Пілот 3 (Грім)',
  'Пілот 4 (Тінь)',
];

export const DEFAULT_MUNITIONS = [
  'важкий бомбер',
  'фпв опто',
  'ударне крило',
  'легкий бомбер',
  'фпв радіо',
  'фпв старлінкольот',
  'фпв',
  'відмова',
  'відс. засоби',
  'скид мавік',
  'гармата',
  'хімарс',
  'РОЗВІДКА',
];

export const DEFAULT_CHANNELS: ChannelStatus[] = [
  { id: 'radio', label: 'Радіо', statusText: 'Штатно', state: 'ok' },
  { id: 'video-1', label: 'Відеозв’язок', statusText: 'Передати', state: 'ok' },
  { id: 'video-2', label: 'Резервний канал', statusText: 'Передати', state: 'ok' },
];

export function createInitialSorties(mission: MissionConfig = DEFAULT_MISSION): SortieRecord[] {
  const now = new Date();
  const t1 = new Date(now.getTime() - 42 * 60 * 1000);
  const t2 = new Date(now.getTime() - 25 * 60 * 1000);
  const t3 = new Date(now.getTime() - 11 * 60 * 1000);

  return [
    {
      id: 'FLT-1041',
      missionId: mission.id,
      missionName: mission.name,
      entryTimestamp: t1.toISOString(),
      entryTimeFormatted: formatDateTimeUa(t1),
      sortieTime: formatDateTimeUa(t1),
      brigade: '161 ОМБр',
      crew: 'Пілот 1 (Сокіл)',
      munition: 'фпв опто',
      dispatchedSorties: 2,
      dispatchedAmmo: 2,
      completedSorties: 2,
      completedHits: 2,
      missedHits: 0,
      outcome: 'Ціль уражено',
      sector: mission.coordinates,
      inSector: mission.inSector || undefined,
      notes: 'Колективне ураження позиції',
      source: 'Ручний ввід',
      syncedToSheets: false,
    },
    {
      id: 'FLT-1042',
      missionId: mission.id,
      missionName: mission.name,
      entryTimestamp: t2.toISOString(),
      entryTimeFormatted: formatDateTimeUa(t2),
      sortieTime: formatDateTimeUa(t2),
      brigade: '31 ОМБр',
      crew: 'Пілот 2 (Беркут)',
      munition: 'скид мавік',
      dispatchedSorties: 1,
      dispatchedAmmo: 3,
      completedSorties: 1,
      completedHits: 1,
      missedHits: 0,
      outcome: 'Ціль уражено',
      sector: mission.coordinates,
      inSector: mission.inSector || undefined,
      notes: 'Доураження по заданих координатах',
      source: 'Ручний ввід',
      syncedToSheets: false,
    },
    {
      id: 'FLT-1043',
      missionId: mission.id,
      missionName: mission.name,
      entryTimestamp: t3.toISOString(),
      entryTimeFormatted: formatDateTimeUa(t3),
      sortieTime: formatDateTimeUa(t3),
      brigade: '161 ОМБр',
      crew: 'Пілот 1 (Сокіл)',
      munition: 'фпв опто',
      dispatchedSorties: 1,
      dispatchedAmmo: 1,
      completedSorties: 0,
      completedHits: 0,
      missedHits: 0,
      outcome: 'Виліт триває',
      sector: mission.coordinates,
      inSector: mission.inSector || undefined,
      notes: 'Супровід цілі у повітрі',
      source: 'Ручний ввід',
      syncedToSheets: false,
    },
  ];
}

export function createInitialEvents(mission: MissionConfig = DEFAULT_MISSION): EventLogEntry[] {
  const now = new Date();
  const make = (
    minsAgo: number,
    category: EventLogEntry['category'],
    title: string,
    details: string,
    severity: EventLogEntry['severity'],
    brigade?: string,
    munition?: string,
    idx = 0
  ): EventLogEntry => {
    const dt = new Date(now.getTime() - minsAgo * 60 * 1000);
    return {
      id: `EVT-${dt.getTime()}-${idx}`,
      timestamp: dt.toISOString(),
      timeFormatted: formatTimeUa(dt),
      dateFormatted: formatDateUa(dt),
      category,
      title,
      details,
      brigade,
      munition,
      missionId: mission.id,
      missionName: mission.name,
      coordinates: mission.coordinates,
      severity,
    };
  };

  return [
    make(
      11,
      'відправлено',
      '161 ОМБр · фпв опто: відправлено (+1)',
      'Виліт у повітрі',
      'normal',
      '161 ОМБр',
      'фпв опто',
      1
    ),
    make(
      18,
      'засіб',
      '161 ОМБр · фпв опто: засіб на позиції',
      'Підготовка засобу ураження',
      'normal',
      '161 ОМБр',
      'фпв опто',
      2
    ),
    make(
      25,
      'влучання',
      '31 ОМБр · скид мавік: влучання в ціль (+1)',
      'Ціль уражено',
      'success',
      '31 ОМБр',
      'скид мавік',
      3
    ),
    make(
      29,
      'відправлено',
      '31 ОМБр · скид мавік: відправлено (+1)',
      'Підтверджено вихід засобу',
      'normal',
      '31 ОМБр',
      'скид мавік',
      4
    ),
    make(
      40,
      'влучання',
      '161 ОМБр · фпв опто: влучання в ціль (+2)',
      'Підтверджено 2 ураження',
      'success',
      '161 ОМБр',
      'фпв опто',
      5
    ),
    make(
      31,
      'екіпажі',
      '31 ОМБр · скид мавік: залучено екіпажів (+1)',
      mission.name,
      'normal',
      '31 ОМБр',
      'скид мавік',
      6
    ),
    make(
      42,
      'екіпажі',
      '161 ОМБр · фпв опто: залучено екіпажів (+2)',
      mission.name,
      'normal',
      '161 ОМБр',
      'фпв опто',
      7
    ),
  ];
}
