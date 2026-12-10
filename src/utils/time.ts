const pad = (n: number) => String(n).padStart(2, '0');

export function formatDateUa(date: Date): string {
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export function formatTimeUa(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatShortTimeUa(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDateTimeUa(date: Date): string {
  return `${formatDateUa(date)}, ${formatTimeUa(date)}`;
}

export function formatDateShortTimeUa(date: Date): string {
  return `${formatDateUa(date)}, ${formatShortTimeUa(date)}`;
}
