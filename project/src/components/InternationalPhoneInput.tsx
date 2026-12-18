import { useEffect, useState } from 'react';

const CALLING_CODES = [
  { code: '+232', label: 'Sierra Leone (+232)' },
  { code: '+234', label: 'Nigeria (+234)' },
  { code: '+233', label: 'Ghana (+233)' },
  { code: '+231', label: 'Liberia (+231)' },
  { code: '+224', label: 'Guinea (+224)' },
  { code: '+220', label: 'The Gambia (+220)' },
  { code: '+221', label: 'Senegal (+221)' },
  { code: '+225', label: "Côte d’Ivoire (+225)" },
  { code: '+254', label: 'Kenya (+254)' },
  { code: '+27', label: 'South Africa (+27)' },
  { code: '+44', label: 'United Kingdom (+44)' },
  { code: '+1', label: 'United States / Canada (+1)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+91', label: 'India (+91)' },
  { code: '+971', label: 'United Arab Emirates (+971)' }
];
const OTHER = 'other';

function parsePhone(value: string) {
  const raw = String(value || '').trim().replace(/[\\s().-]/g, '');
  if (!raw) return { code: '+232', local: '' };
  if (raw.startsWith('+')) {
    const match = [...CALLING_CODES].sort((a, b) => b.code.length - a.code.length).find(item => raw.startsWith(item.code));
    return match
      ? { code: match.code, local: raw.slice(match.code.length).replace(/\\D/g, '') }
      : { code: OTHER, local: raw };
  }
  return { code: '+232', local: raw.replace(/\\D/g, '') };
}

type Props = { value: string; onChange: (value: string) => void; disabled?: boolean; className?: string; id?: string; invalid?: boolean; };
export default function InternationalPhoneInput({ value, onChange, disabled = false, className = '', id = 'matmove-international-phone', invalid = false }: Props) {
  const parsed = parsePhone(value);
  const [code, setCode] = useState(parsed.code);
  const [local, setLocal] = useState(parsed.local);

  useEffect(() => {
    const next = parsePhone(value);
    setCode(next.code);
    setLocal(next.local);
  }, [value]);

  function changeCode(next: string) {
    setCode(next);
    if (next === OTHER) {
      setLocal('');
      onChange('');
      return;
    }
    const digits = local.replace(/\\D/g, '');
    onChange(digits ? next + digits : '');
  }

  function changeNumber(next: string) {
    if (next.trim().startsWith('+')) {
      setCode(OTHER);
      setLocal(next);
      onChange(next.replace(/[\\s().-]/g, ''));
      return;
    }
    const digits = next.replace(/\\D/g, '');
    setLocal(digits);
    onChange(digits ? (code === OTHER ? '+' + digits : code + digits) : '');
  }

  return <div className={`flex min-w-0 items-center gap-2 rounded-xl border bg-white px-3 py-2.5 ${invalid ? 'border-red-400' : 'border-slate-200'} ${className}`}>
    <select aria-label="Country calling code" value={code} disabled={disabled} onChange={event => changeCode(event.target.value)} className="max-w-[58%] min-w-0 border-0 bg-transparent py-1 text-sm font-semibold text-slate-800 outline-none focus:ring-0">
      {CALLING_CODES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
      <option value={OTHER}>Other (enter full number)</option>
    </select>
    <span aria-hidden="true" className="h-6 w-px shrink-0 bg-slate-200"/>
    <input id={id} type="tel" inputMode="tel" autoComplete="tel" value={local} disabled={disabled} onChange={event => changeNumber(event.target.value)} placeholder={code === OTHER ? '+ country code and number' : 'Mobile number'} aria-invalid={invalid} className="min-w-0 flex-1 border-0 bg-transparent py-1 text-sm font-semibold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400 focus:ring-0"/>
  </div>;
}
