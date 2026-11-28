export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAY_MINI = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(dateKey: string, delta: number): string {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + delta);
  return toDateKey(dt);
}

export function getWeekday(dateKey: string): number {
  return parseDateKey(dateKey).getDay();
}

export function formatReadableDate(dateKey: string): string {
  const dt = parseDateKey(dateKey);
  const today = todayKey();
  const yesterday = addDays(today, -1);
  if (dateKey === today) {
    return `Today, ${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }
  if (dateKey === yesterday) {
    return `Yesterday, ${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatTime12h(timeHHMM: string): string {
  if (!timeHHMM || !timeHHMM.includes(':')) return '';
  const [hStr, mStr] = timeHHMM.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeHHMM;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatDurationShort(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  if (seconds > 0) {
    return `${seconds}s`;
  }
  return '0m';
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function getStartOfWeekMonday(dateKey: string): string {
  const dt = parseDateKey(dateKey);
  const day = dt.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  return toDateKey(dt);
}

export function getWeekDates(weekStartMondayKey: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStartMondayKey, i));
}

export function getMonthDates(year: number, monthZeroBased: number): string[] {
  const dates: string[] = [];
  const cursor = new Date(year, monthZeroBased, 1);
  while (cursor.getMonth() === monthZeroBased) {
    dates.push(toDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export function formatWeekRange(weekStartMondayKey: string): string {
  const start = parseDateKey(weekStartMondayKey);
  const end = parseDateKey(addDays(weekStartMondayKey, 6));
  const sameMonth = start.getMonth() === end.getMonth();
  const startText = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endText = sameMonth
    ? String(end.getDate())
    : end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${startText} – ${endText}, ${end.getFullYear()}`;
}

export function formatMonthLabel(year: number, monthZeroBased: number): string {
  return `${MONTH_NAMES[monthZeroBased]} ${year}`;
}

export function pluralizeUnit(unit: string, count: number): string {
  const trimmed = (unit || 'unit').trim();
  if (count === 1) return trimmed;
  if (trimmed.toLowerCase() === 'glass') return 'glasses';
  if (trimmed.endsWith('s')) return trimmed;
  if (/(sh|ch|x|z)$/i.test(trimmed)) return `${trimmed}es`;
  return `${trimmed}s`;
}
