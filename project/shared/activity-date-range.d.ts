export type ActivityDatePreset = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'last7Days' | 'last30Days' | 'thisMonth' | 'lastMonth' | 'custom' | 'allTime';
export const ACTIVITY_TIME_ZONE: 'Africa/Freetown';
export function localDateKey(value: unknown): string;
export function activityDateRangeForPreset(preset: ActivityDatePreset, now?: Date): {fromDate: string; toDate: string};
export function isWithinDateRange(value: unknown, fromDate?: string, toDate?: string): boolean;
