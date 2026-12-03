import { useState } from 'react';
import { CalendarDays, RotateCcw } from 'lucide-react';
import { activityDateRangeForPreset } from '../../shared/activity-date-range.js';

type Preset = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'last7Days' | 'last30Days' | 'thisMonth' | 'lastMonth' | 'custom' | 'allTime';
type Props = {
  fromDate: string;
  toDate: string;
  onFromDateChange: (value: string) => void;
  onToDateChange: (value: string) => void;
  filteredCount: number;
  totalCount: number;
  noun?: string;
};

const presets: { id: Preset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'thisWeek', label: 'This Week' },
  { id: 'lastWeek', label: 'Last Week' },
  { id: 'last7Days', label: 'Last 7 Days' },
  { id: 'last30Days', label: 'Last 30 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'custom', label: 'Custom Date Range' },
  { id: 'allTime', label: 'All Time' },
];

export default function HistoryDateFilter({
  fromDate, toDate, onFromDateChange, onToDateChange, filteredCount, totalCount, noun = 'records',
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<Preset>(() => fromDate || toDate ? 'custom' : 'allTime');
  const invalidRange = Boolean(fromDate && toDate && fromDate > toDate);
  const active = Boolean(fromDate || toDate);
  const selectedLabel = presets.find(preset => preset.id === selectedPreset)?.label || 'All Time';

  function applyPreset(preset: Preset) {
    setSelectedPreset(preset);
    if (preset === 'custom') { setExpanded(true); return; }
    const range = activityDateRangeForPreset(preset);
    onFromDateChange(range.fromDate);
    onToDateChange(range.toDate);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3" aria-label={`${noun} date filter`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-bold text-slate-800 hover:bg-slate-50">
          <CalendarDays size={17} className="text-emerald-700" />
          Filter by date
          <span className={`rounded-full px-2 py-0.5 text-[11px] ${active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{selectedLabel}</span>
        </button>
        {active && <button type="button" onClick={() => applyPreset('allTime')} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"><RotateCcw size={14} /> Clear</button>}
      </div>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {presets.map(preset => (
              <button key={preset.id} type="button" aria-pressed={selectedPreset === preset.id} onClick={() => applyPreset(preset.id)}
                className={selectedPreset === preset.id
                  ? 'min-h-10 rounded-xl border border-emerald-700 bg-emerald-50 px-2 py-2 text-[11px] font-bold text-emerald-800'
                  : 'min-h-10 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50'}>
                {preset.label}
              </button>
            ))}
          </div>
          {selectedPreset === 'custom' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600">From date
                <input type="date" value={fromDate} max={toDate || undefined} onChange={event => { setSelectedPreset('custom'); onFromDateChange(event.target.value); }} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"/>
              </label>
              <label className="block text-xs font-semibold text-slate-600">To date
                <input type="date" value={toDate} min={fromDate || undefined} onChange={event => { setSelectedPreset('custom'); onToDateChange(event.target.value); }} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"/>
              </label>
            </div>
          )}
          {invalidRange && <p role="alert" className="text-xs font-medium text-red-700">The start date must be on or before the end date.</p>}
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500" aria-live="polite">Showing {invalidRange ? 0 : filteredCount} of {totalCount} {noun} · Africa/Freetown</p>
    </section>
  );
}
