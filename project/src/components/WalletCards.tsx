import { useEffect, useRef, useState } from 'react';
import {
  RefreshCw, Plus, Eye, EyeOff, ChevronLeft, ChevronRight, Check, Copy,
  X, ArrowDownLeft, ArrowUpRight, Send, History, Smartphone,
} from 'lucide-react';

type WalletCurrency = 'SLE' | 'USD';

type Props = {
  sleWallet: any;
  usdWallet: any;
  refresh: () => unknown;
  refreshing: boolean;
  createUsd: () => unknown;
  creatingUsd: boolean;
  role: 'rider' | 'driver' | 'merchant';
  isFrozen?: boolean;
  isApproved?: boolean;
  canAddMoney?: boolean;
  canSendMoney?: boolean;
  canWithdraw?: boolean;
  onAddMoney?: () => void;
  onSendMoney?: () => void;
  onWithdraw?: () => void;
  onTransactions?: () => void;
  onGetPaid?: () => void;
};

function verifiedAccountId(wallet: any): string {
  const raw = wallet?.monime_account_id || wallet?.metadata?.monime_account_id;
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  return /^fac-[A-Za-z0-9_-]+$/i.test(value) ? value : '';
}

export default function WalletCards({
  sleWallet,
  usdWallet,
  refresh,
  refreshing,
  createUsd,
  creatingUsd,
  role,
  isFrozen = false,
  isApproved = false,
  canAddMoney = true,
  canSendMoney = true,
  canWithdraw = true,
  onAddMoney,
  onSendMoney,
  onWithdraw,
  onTransactions,
  onGetPaid,
}: Props) {
  const [visible, setVisible] = useState<Record<WalletCurrency, boolean>>({ SLE: false, USD: false });
  const [active, setActive] = useState<0 | 1>(0);
  const [detailsCurrency, setDetailsCurrency] = useState<WalletCurrency | null>(null);
  const [actionsExpanded, setActionsExpanded] = useState(false);
  const [copiedCurrency, setCopiedCurrency] = useState<WalletCurrency | null>(null);
  const [copyError, setCopyError] = useState('');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rail = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  useEffect(() => {
    setVisible({ SLE: false, USD: false });
  }, [
    sleWallet?.monime_account_id,
    sleWallet?.metadata?.monime_account_id,
    usdWallet?.monime_account_id,
    usdWallet?.metadata?.monime_account_id,
  ]);

  useEffect(() => {
    const panels = rail.current?.querySelectorAll<HTMLElement>('.mm-wallet-panel');
    panels?.forEach((panel, index) => {
      if (index === active) panel.removeAttribute('inert');
      else panel.setAttribute('inert', '');
    });
  }, [active]);

  useEffect(() => {
    if (!detailsCurrency) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDetailsCurrency(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [detailsCurrency]);

  function move(index: number) {
    const next = Math.max(0, Math.min(1, index)) as 0 | 1;
    setActive(next);
    const element = rail.current;
    if (!element) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    element.scrollTo({
      left: next * element.clientWidth,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }

  function syncActiveCard() {
    const element = rail.current;
    if (!element || element.clientWidth <= 0) return;
    const next = Math.max(0, Math.min(1, Math.round(element.scrollLeft / element.clientWidth))) as 0 | 1;
    setActive(previous => previous === next ? previous : next);
  }

  async function copyWalletId(currency: WalletCurrency, id: string) {
    setCopyError('');
    try {
      if (!/^fac-[A-Za-z0-9_-]+$/i.test(id)) throw new Error('Invalid wallet account ID.');
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(id);
      setCopiedCurrency(currency);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedCurrency(null), 1200);
    } catch {
      setCopiedCurrency(null);
      setCopyError('Copy is unavailable on this device. Press and hold the account ID above to select and copy it.');
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopyError(''), 3200);
    }
  }

  const detailWallet = detailsCurrency === 'SLE' ? sleWallet : detailsCurrency === 'USD' ? usdWallet : null;
  const detailId = verifiedAccountId(detailWallet);
  const detailStatus = isFrozen ? 'Restricted' : detailId ? 'Linked' : 'Setup pending';
  const accessStatus = isFrozen ? 'Wallet access is restricted.' : isApproved ? 'Identity verification approved.' : 'Some wallet actions remain locked until verification is approved.';

  function triggerAction(action?: () => void) {
    setActionsExpanded(false);
    action?.();
  }

  return (
    <section className="mm-wallet-carousel" aria-label={role + ' MatMove wallets'}>
      <div className="mm-wallet-carousel-heading">
        <div>
          <p className="mm-wallet-eyebrow">Your money, in one place</p>
          <p className="text-sm font-semibold text-slate-600">Swipe between SLE and USD wallets</p>
        </div>
        <div className="mm-wallet-controls">
          <button type="button" aria-label="Previous wallet" disabled={active === 0} onClick={() => move(active - 1)} className="mm-wallet-arrow"><ChevronLeft size={18}/></button>
          <button type="button" aria-label="Next wallet" disabled={active === 1} onClick={() => move(active + 1)} className="mm-wallet-arrow"><ChevronRight size={18}/></button>
        </div>
      </div>

      <div
        ref={rail}
        role="region"
        aria-roledescription="carousel"
        aria-label="SLE and USD wallet cards"
        aria-live="polite"
        tabIndex={0}
        onScroll={syncActiveCard}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            move(active + (event.key === 'ArrowRight' ? 1 : -1));
          }
        }}
        className="mm-wallet-rail"
      >
        {(['SLE', 'USD'] as const).map((currency, index) => {
          const wallet = currency === 'SLE' ? sleWallet : usdWallet;
          const id = verifiedAccountId(wallet);
          const available = wallet?.balanceAvailable === true &&
            typeof wallet.balance === 'number' &&
            Number.isFinite(wallet.balance);
          const status = isFrozen ? 'Restricted' : id ? 'Linked' : 'Setup pending';
          const colour = currency === 'SLE'
            ? 'bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700'
            : 'bg-gradient-to-br from-sky-600 via-cyan-600 to-blue-700';

          return (
            <article
              key={currency}
              aria-label={currency + ' wallet'}
              aria-hidden={active !== index}
              data-wallet-index={index}
              data-active={active === index ? 'true' : 'false'}
              className={'mm-wallet-panel relative min-w-0 overflow-hidden rounded-3xl p-4 text-white ' + colour}
            >
              <button
                type="button"
                aria-label={'Open ' + currency + ' wallet details'}
                onClick={() => { setCopyError(''); setDetailsCurrency(currency); }}
                className="mm-wallet-card-open"
              />
              <div className="mm-wallet-card-content">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/95 p-2 shadow-[0_6px_18px_rgba(8,40,50,.12),0_0_0_1px_rgba(255,255,255,.96)]">
                    <img src="/logo.jpg" alt="MatMove" className="h-6 w-6 object-contain" />
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="mm-wallet-card-status">{status}</span>
                    <button
                      type="button"
                      aria-label={'Refresh ' + currency + ' balance'}
                      disabled={refreshing}
                      onClick={() => void refresh()}
                      className="mm-wallet-card-control rounded-xl bg-white/15 p-2"
                    >
                      <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''}/>
                    </button>
                  </div>
                </div>

                <p className="mt-3 text-[11px] font-extrabold uppercase tracking-[.16em] text-white/80">
                  {currency === 'SLE' ? 'Leone wallet' : 'US dollar wallet'}
                </p>

                <div className="mt-1 flex items-center gap-3">
                  <p className="min-w-0 break-words text-[23px] font-black leading-tight" aria-live="polite">
                    {currency} {visible[currency]
                      ? (available ? Number(wallet.balance).toFixed(2) : id ? 'Unavailable' : 'Not created')
                      : <span aria-label="Balance hidden">••••••</span>}
                  </p>
                  <button
                    type="button"
                    aria-label={(visible[currency] ? 'Hide ' : 'Show ') + currency + ' balance'}
                    aria-pressed={!!visible[currency]}
                    onClick={() => setVisible(old => ({ ...old, [currency]: !old[currency] }))}
                    className="mm-wallet-card-control shrink-0 rounded-xl bg-white/15 p-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                  >
                    {visible[currency] ? <EyeOff size={19}/> : <Eye size={19}/>}
                  </button>
                </div>

                <div className="mt-3 flex min-h-8 items-center justify-between gap-2">
                  {currency === 'USD' && !id ? (
                    <button
                      type="button"
                      disabled={creatingUsd}
                      onClick={() => void createUsd()}
                      className="mm-wallet-card-control inline-flex items-center gap-2 rounded-xl bg-white/20 px-3 py-2 text-xs font-extrabold"
                    >
                      <Plus size={15}/>
                      {creatingUsd ? 'Creating wallet…' : 'Create USD wallet'}
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-white/85">Tap card for account details</span>
                  )}
                  {wallet?.balanceAvailable === false && id && <span className="text-[10px] font-semibold text-white/80">Balance unavailable</span>}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <div className="mm-wallet-pagination" role="group" aria-label="Wallet pages">
        {(['SLE', 'USD'] as const).map((currency, index) => (
          <button
            type="button"
            key={currency}
            aria-label={'Show ' + currency + ' wallet'}
            aria-current={active === index ? 'step' : undefined}
            onClick={() => move(index)}
            className={'mm-wallet-dot ' + (active === index ? 'is-active' : '')}
          >
            <span className="sr-only">{currency} wallet</span>
          </button>
        ))}
      </div>

      <div className="mm-wallet-action-hub">
        <div className="mm-wallet-action-heading">
          <div>
            <p className="mm-wallet-eyebrow">Quick access</p>
            <p className="text-sm font-semibold text-slate-600">Your wallet tools</p>
          </div>
          <button
            type="button"
            aria-label={actionsExpanded ? 'Close wallet actions' : 'Expand wallet actions'}
            aria-expanded={actionsExpanded}
            aria-controls="mm-wallet-action-menu"
            onClick={() => setActionsExpanded(value => !value)}
            className={'mm-wallet-plus ' + (actionsExpanded ? 'is-open' : '')}
          >
            {actionsExpanded ? <X size={21}/> : <Plus size={22}/>}
          </button>
        </div>

        {actionsExpanded && (
          <div id="mm-wallet-action-menu" className="mm-wallet-action-grid" role="group" aria-label="Wallet actions">
            <button type="button" disabled={!canAddMoney} onClick={() => triggerAction(onAddMoney)} className="mm-wallet-action-item">
              <span className="mm-wallet-action-icon"><ArrowDownLeft size={19}/></span>
              <span>Add Money</span>
            </button>
            <button type="button" disabled={!canSendMoney} onClick={() => triggerAction(onSendMoney)} className="mm-wallet-action-item">
              <span className="mm-wallet-action-icon"><Send size={18}/></span>
              <span>Send Money</span>
            </button>
            <button type="button" disabled={!canWithdraw} onClick={() => triggerAction(onWithdraw)} className="mm-wallet-action-item">
              <span className="mm-wallet-action-icon"><ArrowUpRight size={19}/></span>
              <span>Withdraw</span>
            </button>
            <button type="button" onClick={() => triggerAction(onTransactions)} className="mm-wallet-action-item">
              <span className="mm-wallet-action-icon"><History size={19}/></span>
              <span>Transactions</span>
            </button>
            {onGetPaid && (
              <button type="button" onClick={() => triggerAction(onGetPaid)} className="mm-wallet-action-item">
                <span className="mm-wallet-action-icon"><Smartphone size={18}/></span>
                <span>Get Paid</span>
              </button>
            )}
          </div>
        )}
      </div>

      {detailsCurrency && (
        <div
          className="mm-wallet-details-backdrop fixed inset-0 z-[11000] flex items-end justify-center p-0 sm:items-center sm:p-4"
          onMouseDown={event => { if (event.target === event.currentTarget) setDetailsCurrency(null); }}
        >
          <section
            id="mm-wallet-details-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mm-wallet-details-title"
            className="mm-wallet-details-dialog"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="mm-wallet-eyebrow">Wallet information</p>
                <h2 id="mm-wallet-details-title" className="mt-1 text-xl font-extrabold text-slate-900">
                  {detailsCurrency} account details
                </h2>
                <p className="mt-1 text-xs text-slate-500">{detailsCurrency === 'SLE' ? 'Sierra Leonean Leone' : 'United States Dollar'} wallet</p>
              </div>
              <button type="button" aria-label="Close wallet details" onClick={() => setDetailsCurrency(null)} className="mm-wallet-detail-close">
                <X size={18}/>
              </button>
            </div>

            <div className="mm-wallet-detail-status">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Account status</span>
              <strong className={detailStatus === 'Restricted' ? 'text-rose-700' : detailStatus === 'Linked' ? 'text-emerald-700' : 'text-amber-700'}>
                {detailStatus}
              </strong>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">{accessStatus}</p>

            <div className="mt-5 rounded-2xl border border-[#dceee9] bg-[#f6fbf9] p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[#087b5a]">{detailsCurrency} account ID</p>
                {copiedCurrency === detailsCurrency && <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><Check size={14}/> Copied</span>}
              </div>
              <code className="mm-wallet-detail-account-id" aria-label={detailsCurrency + ' account ID'}>{detailId || 'Wallet setup pending'}</code>
              <button
                type="button"
                disabled={!detailId}
                onClick={() => void copyWalletId(detailsCurrency, detailId)}
                className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-sky-600 px-4 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45"
              >
                {copiedCurrency === detailsCurrency ? <Check size={17}/> : <Copy size={17}/>}
                {copiedCurrency === detailsCurrency ? 'Copied' : 'Copy account ID'}
              </button>
              {copyError && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-800">{copyError}</p>}
            </div>

            <p className="mt-4 text-xs leading-5 text-slate-500">Share this account ID only with someone who needs to send you money. MatMove will never ask you to disclose your password or passkey.</p>
          </section>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {copiedCurrency ? copiedCurrency + ' account ID copied.' : ''}
      </p>
    </section>
  );
}
