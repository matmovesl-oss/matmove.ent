/** MatMove's business timezone for dates shown in activity histories. */
export const ACTIVITY_TIME_ZONE = 'Africa/Freetown';

/** Convert a timestamp to a YYYY-MM-DD business-date key. */
export function localDateKey(value) {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ACTIVITY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type) => parts.find((entry) => entry.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dateFromKey(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}
function keyFromDate(date) { return date.toISOString().slice(0, 10); }
function shiftDate(key, days) {
  const date = dateFromKey(key);
  date.setUTCDate(date.getUTCDate() + days);
  return keyFromDate(date);
}

/** Preset range boundaries are inclusive and calculated from Africa/Freetown dates. */
export function activityDateRangeForPreset(preset, now = new Date()) {
  const today = localDateKey(now);
  if (!today || preset === 'allTime' || preset === 'custom') return { fromDate: '', toDate: '' };
  if (preset === 'today') return { fromDate: today, toDate: today };
  if (preset === 'yesterday') {
    const yesterday = shiftDate(today, -1);
    return { fromDate: yesterday, toDate: yesterday };
  }
  if (preset === 'last7Days') return { fromDate: shiftDate(today, -6), toDate: today };
  if (preset === 'last30Days') return { fromDate: shiftDate(today, -29), toDate: today };
  const date = dateFromKey(today);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  const thisWeekStart = shiftDate(today, -daysSinceMonday);
  if (preset === 'thisWeek') return { fromDate: thisWeekStart, toDate: today };
  if (preset === 'lastWeek') return { fromDate: shiftDate(thisWeekStart, -7), toDate: shiftDate(thisWeekStart, -1) };
  const monthStart = today.slice(0, 8) + '01';
  if (preset === 'thisMonth') return { fromDate: monthStart, toDate: today };
  if (preset === 'lastMonth') {
    const lastDayPreviousMonth = shiftDate(monthStart, -1);
    return { fromDate: lastDayPreviousMonth.slice(0, 8) + '01', toDate: lastDayPreviousMonth };
  }
  return { fromDate: '', toDate: '' };
}

/** Inclusive business-date range comparison. Invalid timestamps are excluded only when filtering. */
export function isWithinDateRange(value, fromDate = '', toDate = '') {
  if (!fromDate && !toDate) return true;
  const key = localDateKey(value);
  if (!key) return false;
  if (fromDate && key < fromDate) return false;
  if (toDate && key > toDate) return false;
  return true;
}
