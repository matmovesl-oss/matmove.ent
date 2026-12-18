import { useEffect, useState } from 'react';
import { CheckCircle2, Contact, Search, ShieldCheck } from 'lucide-react';
import { walletFetch } from '@/lib/apiFetch';

type Currency = 'SLE' | 'USD';
export type VerifiedRecipient = { name: string; maskedPhone: string; currency: Currency; accountId: string; verified: true };
type ContactPicker = { select: (properties: string[], options?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
type Props = { currency: Currency; disabled: boolean; online: boolean; onVerified: (recipient: VerifiedRecipient | null) => void; };

export default function TransferRecipientPicker({ currency, disabled, online, onVerified }: Props) {
  const [mode, setMode] = useState<'user' | 'contact'>('user');
  const [value, setValue] = useState('');
  const [verified, setVerified] = useState<VerifiedRecipient | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [browserOnline, setBrowserOnline] = useState(typeof navigator === 'undefined' ? false : navigator.onLine);
  const [contactPickerAvailable] = useState(typeof navigator !== 'undefined' && !!(navigator as Navigator & { contacts?: ContactPicker }).contacts?.select);
  useEffect(() => {
    const cameOnline = () => setBrowserOnline(true);
    const wentOffline = () => setBrowserOnline(false);
    window.addEventListener('online', cameOnline);
    window.addEventListener('offline', wentOffline);
    return () => { window.removeEventListener('online', cameOnline); window.removeEventListener('offline', wentOffline); };
  }, []);
  const isOnline = online && browserOnline;

  function updateValue(next: string) {
    setValue(next);
    setVerified(null);
    setError('');
    setNotice('');
    onVerified(null);
  }

  async function verify(rawValue = value) {
    if (busy || disabled) return;
    if (!isOnline || !navigator.onLine) {
      setError('Reconnect to the internet before verifying a recipient.');
      return;
    }
    const raw = rawValue.trim();
    if (!raw) {
      setError('Enter a phone number or MatMove wallet ID.');
      return;
    }
    const accountId = /^fac-[A-Za-z0-9_-]+$/i.test(raw);
    setBusy(true);
    setError('');
    setNotice('');
    setVerified(null);
    onVerified(null);
    try {
      const result = await walletFetch('/api/get-live-wallet', {
        action: 'transfer_recipient_lookup',
        currency,
        ...(accountId ? { accountId: raw } : { phone: raw })
      });
      if (!result.response.ok || !result.data?.recipient?.verified) {
        throw new Error(result.data?.error || 'We could not verify this MatMove recipient. Check the details and wallet currency.');
      }
      const recipient = result.data.recipient as VerifiedRecipient;
      setVerified(recipient);
      onVerified(recipient);
      setNotice('Recipient verified. Check the name and currency before continuing.');
    } catch (cause: any) {
      setError(cause?.message || 'Recipient verification is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseContact() {
    if (busy || disabled) return;
    const contactPicker = (navigator as Navigator & { contacts?: ContactPicker }).contacts;
    if (!contactPicker?.select) {
      setError('Contact selection is not supported by this browser. Enter or paste the contact’s international phone number instead.');
      return;
    }
    try {
      setError('');
      setNotice('');
      const contacts = await contactPicker.select(['name', 'tel'], { multiple: false });
      const selected = contacts?.[0];
      const phone = selected?.tel?.find(item => String(item).trim());
      if (!phone) {
        setError('The selected contact has no phone number. Enter the number manually.');
        return;
      }
      updateValue(phone);
      await verify(phone);
    } catch (cause: any) {
      if (cause?.name !== 'AbortError') setError(cause?.message || 'The contact could not be selected. You can enter the number manually.');
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3" aria-label="Transfer recipient">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={disabled || busy} onClick={() => { setMode('user'); updateValue(''); }} aria-pressed={mode === 'user'} className={`min-h-11 rounded-xl px-3 text-xs font-extrabold ${mode === 'user' ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>MatMove User</button>
        <button type="button" disabled={disabled || busy} onClick={() => { setMode('contact'); updateValue(''); }} aria-pressed={mode === 'contact'} className={`min-h-11 rounded-xl px-3 text-xs font-extrabold ${mode === 'contact' ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>Phone Contact</button>
      </div>

      {mode === 'contact' && <div className="rounded-xl border border-sky-100 bg-sky-50 p-3">
        <p className="text-xs leading-5 text-sky-900">Choose one contact. MatMove only reads the selected name and phone number for this transfer check; it does not change your phone contacts or upload your address book.</p>
        {contactPickerAvailable ? <button type="button" disabled={disabled || busy || !isOnline} onClick={() => void chooseContact()} className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 text-xs font-bold text-sky-900 shadow-sm disabled:opacity-50"><Contact size={16}/>Choose from phone contacts</button> : <p className="mt-2 text-xs font-semibold text-sky-900">This browser does not provide a contact picker. Enter or paste the person’s international phone number below.</p>}
      </div>}

      <div className="space-y-2">
        <label className="block text-xs font-bold text-slate-700">{mode === 'user' ? 'Phone number or MatMove wallet ID' : 'Selected contact phone number'}
          <input type="text" inputMode="text" autoComplete="off" value={value} disabled={disabled || busy} onChange={event => updateValue(event.target.value)} placeholder="+232 76 000 000 or fac-..." className="mt-1.5 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-emerald-500"/>
        </label>
        <button type="button" disabled={disabled || busy || !isOnline || !value.trim()} onClick={() => void verify()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-50">
          <Search size={16}/>{busy ? 'Verifying recipient…' : 'Find MatMove recipient'}
        </button>
      </div>

      {error && <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs font-semibold text-rose-800">{error}</p>}
      {verified && <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-white p-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white shadow-sm"><img src="/logo.jpg" alt="MatMove" className="h-8 w-8 object-contain"/></span>
        <span className="min-w-0 flex-1"><strong className="block truncate text-sm text-slate-900">{verified.name}</strong><small className="block text-xs text-slate-500">{verified.maskedPhone} · {verified.currency} wallet</small></span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-extrabold text-emerald-800"><ShieldCheck size={12}/> Verified</span>
        <CheckCircle2 size={16} className="shrink-0 text-emerald-700"/>
      </div>}
      {notice && <p role="status" className="text-xs font-semibold text-emerald-800">{notice}</p>}
      {!isOnline && <p className="text-xs text-amber-800">You are offline. Recipient verification and transfers are unavailable.</p>}
      <p className="text-[11px] leading-4 text-slate-500">Only a verified recipient with a matching {currency} wallet can be selected. SLE transfers stay SLE-to-SLE; USD transfers stay USD-to-USD.</p>
    </section>
  );
}
