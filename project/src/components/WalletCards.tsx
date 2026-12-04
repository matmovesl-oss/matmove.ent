

import { useEffect, useRef, useState } from 'react';
import {
  IdCard,
  RefreshCw,
  Plus,
  Eye, EyeOff, ChevronLeft, ChevronRight, Check,
} from 'lucide-react';

type Props = {
  sleWallet: any;
  usdWallet: any;
  refresh: () => unknown;
  refreshing: boolean;
  createUsd: () => unknown;
  creatingUsd: boolean;
  role: 'rider' | 'driver' | 'merchant';
};

export default function WalletCards({
  sleWallet,
  usdWallet,
  refresh,
  refreshing,
  createUsd,
  creatingUsd,
  role,
}: Props) {
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState(0);
  const [selectedAccount, setSelectedAccount] = useState<{currency: 'SLE' | 'USD'; id: string} | null>(null);
  const [copyFeedback, setCopyFeedback] = useState('');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  async function copyWalletId() {
    if (!selectedAccount) return;
    try {
      await navigator.clipboard.writeText(selectedAccount.id);
      setCopyFeedback('Wallet ID copied successfully.');
    } catch {
      setCopyFeedback('Copy is unavailable in this browser. Select the Wallet ID above to copy it.');
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopyFeedback(''), 2600);
  }
  useEffect(() => { setVisible({}); }, [sleWallet?.monime_account_id, sleWallet?.metadata?.monime_account_id, usdWallet?.monime_account_id, usdWallet?.metadata?.monime_account_id]);
  const rail = useRef<HTMLDivElement>(null);
  function move(index: number) {
    const next = Math.max(0, Math.min(1, index));
    const el = rail.current;
    if (el) el.scrollTo({left: el.clientWidth * next, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  }


  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-600">Your wallets · swipe to change currency</p>
        <div className="flex gap-2">
          <button type="button" aria-label="Previous wallet" disabled={active === 0} onClick={() => move(active - 1)} className="rounded-full border p-2 disabled:opacity-40"><ChevronLeft size={18}/></button>
          <button type="button" aria-label="Next wallet" disabled={active === 1} onClick={() => move(active + 1)} className="rounded-full border p-2 disabled:opacity-40"><ChevronRight size={18}/></button>
        </div>
      </div>
      <div ref={rail} role="region" aria-label="SLE and USD wallets" tabIndex={0}
        onScroll={e => {const el=e.currentTarget; setActive(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));}}
        onKeyDown={e => {if(e.target!==e.currentTarget)return; if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(active+(e.key==='ArrowRight'?1:-1));}}}
        className="flex w-full snap-x snap-mandatory overflow-x-auto rounded-3xl" style={{overscrollBehaviorX:'contain'}}>
        {(['SLE', 'USD'] as const).map(currency => {
          const wallet =
            currency === 'SLE'
              ? sleWallet
              : usdWallet;

          const id =
            wallet?.monime_account_id ||
            wallet?.metadata?.monime_account_id;

          const available =
            wallet?.balanceAvailable === true &&
            typeof wallet.balance === 'number' &&
            Number.isFinite(wallet.balance);

          const colour =
            currency === 'SLE'
              ? 'bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700'
              : 'bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700';

          return (
            <article
              key={currency}
              aria-label={`${currency} wallet`}
              className={`relative w-full min-w-0 shrink-0 snap-center overflow-hidden rounded-3xl p-4 text-white shadow-xl ${colour}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/80 bg-white/95 p-2 shadow-[0_4px_12px_rgba(8,40,50,.16)]">
                  <img src="/logo.jpg" alt="MatMove" className="h-7 w-7 object-contain" />
                </div>

                <button
                  aria-label={`Refresh ${currency} balance`}
                  disabled={refreshing}
                  onClick={() => void refresh()}
                  className="rounded-xl bg-white/15 p-2"
                >
                  <RefreshCw
                    size={18}
                    className={
                      refreshing ? 'animate-spin' : ''
                    }
                  />
                </button>
              </div>

              <p className="mt-4 text-xs font-bold uppercase tracking-widest text-white/80">
                {currency === 'SLE'
                  ? 'Leone wallet'
                  : 'US dollar wallet'}
              </p>

              <div className="mt-2 flex items-center gap-3">
                <p className="min-w-0 break-words text-2xl font-black" aria-live="polite">
                  {currency} {visible[currency] ? (available ? Number(wallet.balance).toFixed(2) : id ? 'Unavailable' : 'Not created') : <span aria-label="Balance hidden">••••••</span>}
                </p>
                <button type="button" aria-label={`${visible[currency] ? 'Hide' : 'Show'} ${currency} balance`} aria-pressed={!!visible[currency]}
                  onClick={() => setVisible(old => ({...old,[currency]:!old[currency]}))}
                  className="shrink-0 rounded-xl bg-white/15 p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
                  {visible[currency] ? <EyeOff size={21}/> : <Eye size={21}/>}
                </button>
              </div>

              {currency === 'USD' && !id ? (
                <button
                  disabled={creatingUsd}
                  onClick={() => void createUsd()}
                  className="mt-4 flex items-center gap-2 rounded-xl bg-white/20 px-4 py-3 font-bold"
                >
                  <Plus size={16} />

                  {creatingUsd
                    ? 'Creating...'
                    : 'Create USD wallet'}
                </button>
              ) : id && /^fac-/i.test(String(id)) ? (
                <button
                  type="button"
                  onClick={() => setSelectedAccount({currency, id: String(id)})}
                  className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/30 bg-white/15 px-3 py-2 text-sm font-bold text-white hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                >
                  <IdCard size={17}/> Wallet ID
                </button>
              ) : (
                <p className="mt-4 text-sm text-white/85">Wallet setup pending.</p>
              )}
            </article>
          );
        })}
      </div>

      {selectedAccount && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={event => { if (event.target === event.currentTarget) setSelectedAccount(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="wallet-id-title" className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">MoneyMe financial account</p>
                <h3 id="wallet-id-title" className="mt-1 text-xl font-black">{selectedAccount.currency} Wallet ID</h3>
              </div>
              <button type="button" onClick={() => setSelectedAccount(null)} aria-label="Close wallet ID" className="rounded-xl bg-slate-100 p-2 text-slate-600">×</button>
            </div>
            <p className="mt-3 text-sm text-slate-600">This is the original FAC ID returned by MoneyMe for your verified financial account.</p>
            <p className="mt-4 break-all rounded-2xl border border-slate-200 bg-slate-50 p-4 font-mono text-base font-bold text-slate-900">{selectedAccount.id}</p>
            {copyFeedback && <p role="status" aria-live="polite" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">{copyFeedback}</p>}
            <button type="button" onClick={() => void copyWalletId()} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition active:scale-[.98]">{copyFeedback.startsWith('Wallet ID copied') ? <Check size={17}/> : <IdCard size={17}/>} {copyFeedback.startsWith('Wallet ID copied') ? 'Copied!' : 'Copy Wallet ID'}</button>
          </section>
        </div>
      )}

      <div className="flex justify-center gap-3" aria-label="Choose wallet">
        {['SLE','USD'].map((currency,index)=><button type="button" key={currency} aria-label={`Show ${currency} wallet`} aria-current={active===index?'true':undefined} onClick={()=>move(index)} className={`rounded-full px-4 py-1 text-xs font-bold ${active===index?'bg-slate-900 text-white':'bg-slate-100 text-slate-600'}`}>{currency}</button>)}
      </div>
    </div>
  );
}
