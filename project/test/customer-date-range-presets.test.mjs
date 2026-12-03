import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { activityDateRangeForPreset, localDateKey, isWithinDateRange } from '../shared/activity-date-range.js';

const now = new Date('2026-12-03T23:30:00.000Z');
test('MatMove activity dates are calculated in Africa/Freetown', () => {
  assert.equal(localDateKey(now), '2026-12-03');
  assert.equal(localDateKey(new Date('2026-12-03T23:59:59.999Z')), '2026-12-03');
});
test('activity date presets return inclusive business-date ranges', () => {
  assert.deepEqual(activityDateRangeForPreset('today', now), { fromDate:'2026-12-03', toDate:'2026-12-03' });
  assert.deepEqual(activityDateRangeForPreset('yesterday', now), { fromDate:'2026-12-02', toDate:'2026-12-02' });
  assert.deepEqual(activityDateRangeForPreset('thisWeek', now), { fromDate:'2026-11-30', toDate:'2026-12-03' });
  assert.deepEqual(activityDateRangeForPreset('lastWeek', now), { fromDate:'2026-11-23', toDate:'2026-11-29' });
  assert.deepEqual(activityDateRangeForPreset('last7Days', now), { fromDate:'2026-11-27', toDate:'2026-12-03' });
  assert.deepEqual(activityDateRangeForPreset('last30Days', now), { fromDate:'2026-11-04', toDate:'2026-12-03' });
  assert.deepEqual(activityDateRangeForPreset('thisMonth', now), { fromDate:'2026-12-01', toDate:'2026-12-03' });
  assert.deepEqual(activityDateRangeForPreset('lastMonth', now), { fromDate:'2026-11-01', toDate:'2026-11-30' });
  assert.deepEqual(activityDateRangeForPreset('custom', now), { fromDate:'', toDate:'' });
  assert.deepEqual(activityDateRangeForPreset('allTime', now), { fromDate:'', toDate:'' });
});
test('business-date comparisons remain inclusive and exclude invalid timestamps when filtering', () => {
  assert.equal(isWithinDateRange('2026-12-03T23:30:00.000Z','2026-12-03','2026-12-03'), true);
  assert.equal(isWithinDateRange('2026-12-02T23:59:59.000Z','2026-12-03',''), false);
  assert.equal(isWithinDateRange('not-a-date','2026-12-01','2026-12-04'), false);
  assert.equal(isWithinDateRange('2026-12-01T12:00:00.000Z','',''), true);
});
test('customer date-filter and navigation UI expose required time segments and primary destinations', async () => {
  const filter = await readFile(new URL('../src/components/HistoryDateFilter.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  for(const label of ['Today','Yesterday','This Week','Last Week','Last 7 Days','Last 30 Days','This Month','Last Month','Custom Date Range','All Time']) assert.ok(filter.includes(label), 'Missing date range option '+label);
  for(const label of ['Home','Rides','Wallet','Profile']) assert.ok(app.includes("label: '"+label+"'"));
  assert.match(app,/mm-portal-nav-indicator/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/env\(safe-area-inset-bottom/);
});
