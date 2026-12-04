import { useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink, Link2, Share2, ShieldCheck, X } from 'lucide-react';

export default function ReceiveMoneyPanel({ sleWallet, usdWallet, role, onClose }: {
  sleWallet: any;
  usdWallet: any;
  role: 'rider' | 'driver' | 'merchant';
  onClose: () => void;
}) {
  const [copiedLabel, setCopiedLabel] = useState('');
  const [error, setError] = useState('');
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  const sleAccountId = typeof (sleWallet?.monime_account_id || sleWallet?.metadata?.monime_account_id) === 'string'
    ? (sleWallet?.monime_account_id || sleWallet?.metadata?.monime_account_id) : null;
  const usdAccountId = typeof (usdWallet?.monime_account_id || usdWallet?.metadata?.monime_account_id) === 'string'
    ? (usdWallet?.monime_account_id || usdWallet?.metadata?.monime_account_id) : null;
  const roleTitle = role === 'driver' ? 'Driver receiving details'
    : role === 'merchant' ? 'Merchant receiving details' : 'Rider receiving details';
  const monimeUvan = typeof sleWallet?.monime_uvan === 'string' && /^\d{6,20}$/.test(sleWallet.monime_uvan.trim())
    ? sleWallet.monime_uvan.trim() : null;
  const monimePaymentUrl = monimeUvan ? 'https://pay.monime.io/' + monimeUvan : null;

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setError('');
      setCopiedLabel(label);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedLabel(''), 1000);
    } catch {
      setError('Unable to copy ' + label.toLowerCase() + '. Select the details and copy them manually.');
    }
  }

  async function shareAccount(currency: 'SLE' | 'USD', id: string) {
    const text = 'MatMove ' + currency + ' receiving account ID: ' + id;
    try {
      if (navigator.share) await navigator.share({ title: 'MatMove receiving account', text });
      else await copy(text, currency + ' account details');
    } catch (cause: any) {
      if (cause?.name !== 'AbortError') setError('Unable to share the account ID. Copy it instead.');
    }
  }

  async function shareMonimeLink() {
    if (!monimePaymentUrl) return;
    try {
      if (navigator.share) await navigator.share({
        title: 'Payment link',
        text: 'Use this secure payment link to send money to my MatMove SLE wallet.',
        url: monimePaymentUrl,
      });
      else await copy(monimePaymentUrl, 'Payment link');
    } catch (cause: any) {
      if (cause?.name !== 'AbortError') setError('Unable to share the payment link. Copy it instead.');
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/45 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" className="mm-glass-tile max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl p-4 text-slate-800 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-5" aria-labelledby="receive-money-title">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="mm-glass-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"><Link2 size={21}/></div>
            <div className="min-w-0 flex-1">
              <h3 id="receive-money-title" className="text-base font-extrabold">Get paid</h3>
              <p className="mt-1 text-sm leading-5 text-slate-600">{roleTitle}. Use the account details below to receive money.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Get paid" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/70 text-slate-600"><X size={19}/></button>
        </div>

        <div className="rounded-2xl border border-sky-100 bg-sky-50/80 p-3 text-sm leading-5 text-sky-950">
          <p className="font-bold">How it works</p>
          <p className="mt-1">Choose the currency, copy or share that account ID, and give it to the person sending you money. Only share the receiving details—not your MatMove sign-in or passcode.</p>
        </div>

        {copiedLabel && <div role="status" aria-live="polite" className="mt-3 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-4 py-3 text-sm font-bold text-emerald-800"><ShieldCheck size={17}/> {copiedLabel} copied successfully</div>}

        <div className="mt-4 space-y-3">
          {([
            { currency: 'SLE' as const, id: sleAccountId },
            { currency: 'USD' as const, id: usdAccountId },
          ]).map(account => (
            <article key={account.currency} className="rounded-2xl border border-white/90 bg-white/80 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{account.currency} receiving account</p>
                <span className={account.id ? 'rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700' : 'rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-700'}>{account.id ? 'Available' : 'Not linked'}</span>
              </div>
              {account.id ? <>
                <p className="mt-2 break-all font-mono text-base font-extrabold tracking-wide text-slate-900">{account.id}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void copy(account.id!, account.currency + ' account ID')} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700"><Copy size={15}/>{copiedLabel === account.currency + ' account ID' ? 'Copied ✓' : 'Copy account ID'}</button>
                  <button type="button" onClick={() => void shareAccount(account.currency, account.id!)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-3 py-2 text-sm font-bold text-white"><Share2 size={15}/>Share</button>
                </div>
              </> : <p className="mt-2 text-sm text-slate-500">This currency account is not linked yet.</p>}
            </article>
          ))}
        </div>

        {monimePaymentUrl && <article className="mt-4 rounded-2xl border border-white/90 bg-white/80 p-3">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-600">SLE payment link</p>
          <p className="mt-1 break-all font-mono text-sm font-bold text-slate-900">{monimePaymentUrl}</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">This opens the payment provider's secure checkout.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={monimePaymentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700"><ExternalLink size={15}/>Open link</a>
            <button type="button" onClick={() => void copy(monimePaymentUrl, 'Payment link')} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700"><Copy size={15}/>{copiedLabel === 'Payment link' ? 'Copied ✓' : 'Copy link'}</button>
            <button type="button" onClick={() => void shareMonimeLink()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-3 py-2 text-sm font-bold text-white"><Share2 size={15}/>Share link</button>
          </div>
        </article>}

        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </section>
    </div>
  );
}
