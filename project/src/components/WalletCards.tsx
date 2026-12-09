

import { useEffect, useRef, useState, type TouchEvent } from 'react';
import {
  RefreshCw,
  Plus,
  Eye, EyeOff, ChevronLeft, ChevronRight, Check, Copy,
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
  const [copiedCurrency, setCopiedCurrency] = useState<'SLE' | 'USD' | null>(null);
  const [copyError, setCopyError] = useState('');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartX = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  async function copyWalletId(currency: 'SLE' | 'USD', id: string) {
    setCopyError('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(id);
      setCopiedCurrency(currency);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedCurrency(null), 1000);
    } catch {
      setCopiedCurrency(null);
      setCopyError(`Copy is unavailable. Select the visible ${currency} account ID to copy it.`);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopyError(''), 2200);
    }
  }
  useEffect(() => { setVisible({}); }, [sleWallet?.monime_account_id, sleWallet?.metadata?.monime_account_id, usdWallet?.monime_account_id, usdWallet?.metadata?.monime_account_id]);
  const rail = useRef<HTMLDivElement>(null);
  function move(index: number) {
    setActive(Math.max(0, Math.min(1, index)));
  }
  function startSwipe(event: TouchEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, select, textarea')) {
      touchStartX.current = null;
      return;
    }
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }
  function finishSwipe(event: TouchEvent<HTMLDivElement>) {
    const start = touchStartX.current;
    touchStartX.current = null;
    if (start === null) return;
    const end = event.changedTouches[0]?.clientX;
    if (typeof end !== 'number') return;
    const delta = end - start;
    if (Math.abs(delta) < 44) return;
    move(active + (delta < 0 ? 1 : -1));
  }
  useEffect(() => {
    const panels = rail.current?.querySelectorAll<HTMLElement>('.mm-wallet-panel');
    panels?.forEach((panel, index) => {
      if (index === active) panel.removeAttribute('inert');
      else panel.setAttribute('inert', '');
    });
  }, [active]);


  return (
    <section className="mm-wallet-carousel" aria-label={`${role} MatMove wallets`}>
      <div className="mm-wallet-carousel-heading">
        <div><p className="mm-wallet-eyebrow">Your money, in one place</p><p className="text-sm font-semibold text-slate-600">Swipe between your SLE and USD wallets</p></div>
        <div className="mm-wallet-controls">
          <button type="button" aria-label="Previous wallet" disabled={active === 0} onClick={() => move(active - 1)} className="mm-wallet-arrow"><ChevronLeft size={18}/></button>
          <button type="button" aria-label="Next wallet" disabled={active === 1} onClick={() => move(active + 1)} className="mm-wallet-arrow"><ChevronRight size={18}/></button>
        </div>
      </div>
      <div ref={rail} role="region" aria-roledescription="carousel" aria-label="SLE and USD wallet cards" aria-live="polite" tabIndex={0}
        onTouchStart={startSwipe}
        onTouchEnd={finishSwipe}
        onTouchCancel={() => { touchStartX.current = null; }}
        onKeyDown={e => {if(e.target!==e.currentTarget)return; if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(active+(e.key==='ArrowRight'?1:-1));}}}
        className="mm-wallet-rail">
        {(['SLE', 'USD'] as const).map((currency,index) => {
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
              : 'bg-gradient-to-br from-sky-600 via-cyan-600 to-blue-700';

          return (
            <article
              key={currency}
              aria-label={`${currency} wallet`}
              aria-hidden={active !== index}
              data-wallet-index={index}
              className={`mm-wallet-panel ${active === index ? 'is-active' : index === 0 ? 'is-behind-left' : 'is-behind-right'} relative w-full min-w-0 overflow-hidden rounded-3xl p-4 text-white ${colour}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/95 p-2 shadow-[0_6px_18px_rgba(8,40,50,.12),0_0_0_1px_rgba(255,255,255,.96)]">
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
              ) : !id ? (
                <p className="mt-4 text-sm text-white/85">Wallet setup pending.</p>
              ) : null}
            </article>
          );
        })}
      </div>


      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="SLE and USD account IDs">
        {(['SLE', 'USD'] as const).map(currency => {
          const wallet = currency === 'SLE' ? sleWallet : usdWallet;
          const rawId = wallet?.monime_account_id || wallet?.metadata?.monime_account_id;
          const id = typeof rawId === 'string' && /^fac-[A-Za-z0-9_-]+$/i.test(rawId.trim()) ? rawId.trim() : '';
          const copied = copiedCurrency === currency;

          return (
            <div key={currency} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#d9ece7] bg-white/90 px-3 py-2.5 shadow-sm">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[#087b5a]">{currency} account ID</p>
                <p title={id || undefined} className="mt-1 truncate font-mono text-xs font-bold text-[#426477]">
                  {id || 'Wallet setup pending'}
                </p>
              </div>
              <button
                type="button"
                disabled={!id}
                onClick={() => void copyWalletId(currency, id)}
                aria-label={`Copy ${currency} account ID`}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#cde8e1] bg-[#f1faf7] px-3 text-xs font-extrabold text-[#087b5a] transition hover:bg-[#e3f6ee] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {copied ? <Check size={14}/> : <Copy size={14}/>}
                {copied ? 'Copied' : `Copy ${currency}`}
              </button>
            </div>
          );
        })}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {copiedCurrency ? `${copiedCurrency} account ID copied.` : ''}
      </p>
      {copyError && <p role="status" aria-live="polite" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{copyError}</p>}

      <div className="mm-wallet-pagination" role="group" aria-label="Wallet pages">
        {(['SLE','USD'] as const).map((currency,index)=><button type="button" key={currency} aria-label={`Show ${currency} wallet`} aria-current={active===index?'step':undefined} onClick={()=>move(index)} className={`mm-wallet-dot ${active===index?'is-active':''}`}><span className="sr-only">{currency} wallet</span></button>)}
      </div>
    </section>
  );
}
