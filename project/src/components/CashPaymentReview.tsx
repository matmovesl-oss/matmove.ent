import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Banknote, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { attachTripContacts } from '@/lib/tripContacts';

type CashReviewRole = 'rider' | 'merchant';
type Props = { userId: string; role: CashReviewRole; onBack: () => void };
type CashReviewCase = {
  id: string;
  rider_id: string;
  payment_method?: string | null;
  status?: string | null;
  service_type?: string | null;
  pickup_location?: string | null;
  destination_location?: string | null;
  fare_amount?: number | string | null;
  created_at?: string | null;
  cashPayment?: Record<string, any> | null;
  paymentInfo?: Record<string, any> | null;
  [key: string]: any;
};

function dateLabel(value?: string | null) {
  if (!value) return 'Date not recorded';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Date not recorded' : parsed.toLocaleString('en-SL', { dateStyle: 'medium', timeStyle: 'short' });
}
function confirmed(value: unknown) { return value === true; }

export default function CashPaymentReview({ userId, role, onBack }: Props) {
  const [cases, setCases] = useState<CashReviewCase[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    if (!userId) return;
    setError('');
    try {
      const { data, error: queryError } = await supabase
        .from('bookings')
        .select('*')
        .eq('rider_id', userId)
        .eq('payment_method', 'cash')
        .eq('status', 'cash_review_required')
        .order('created_at', { ascending: false })
        .limit(100);
      if (queryError) throw queryError;
      if (!Array.isArray(data) || data.some((row: any) => row?.rider_id !== userId || row?.payment_method !== 'cash' || row?.status !== 'cash_review_required')) {
        throw new Error('Cash payment review records could not be verified.');
      }
      const enriched = await attachTripContacts(data as CashReviewCase[]);
      setCases(enriched.filter(row => row.rider_id === userId && row.payment_method === 'cash' && row.status === 'cash_review_required'));
    } catch (cause: any) {
      setError(cause?.message || 'Cash payment review is temporarily unavailable.');
    } finally {
      setLoaded(true);
    }
  }, [userId]);

  useEffect(() => {
    setLoaded(false);
    void load();
    const channel = supabase.channel(`cash-payment-review:${role}:${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'bookings',
        filter: `rider_id=eq.${userId}`,
      }, () => { void load(); })
      .subscribe();
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void load();
    }, 30000);
    const onResume = () => { if (document.visibilityState !== 'hidden') void load(); };
    window.addEventListener('focus', onResume);
    window.addEventListener('online', onResume);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('online', onResume);
      void supabase.removeChannel(channel);
    };
  }, [load, refreshKey, role, userId]);

  const participantStatus = (row: CashReviewCase, participant: 'driver' | 'rider') => {
    const cash = row.cashPayment || row.paymentInfo || {};
    const key = participant === 'driver' ? 'driverCashConfirmed' : 'riderCashConfirmed';
    const alternate = participant === 'rider' ? cash.customerCashConfirmed : undefined;
    return confirmed(cash[key] ?? alternate);
  };

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-3 pb-10 pt-4 sm:px-6" aria-label="Cash payment review">
      <header className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back to Wallet" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-white bg-white text-slate-700 shadow-sm">
          <ArrowLeft size={19}/>
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-[.16em] text-amber-700">Wallet · Cash payments</p>
          <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">Cash payment review</h1>
          <p className="mt-1 text-xs text-slate-500">Review cash-ride cases that need MatMove verification.</p>
        </div>
        <button type="button" onClick={() => { setLoaded(false); setRefreshKey(value => value + 1); }} aria-label="Refresh cash payment cases" title="Refresh" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600">
          <RefreshCw size={16}/>
        </button>
      </header>

      <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-amber-800"><ShieldCheck size={20}/></span>
          <div>
            <h2 className="text-sm font-extrabold text-amber-950">Your original payment record is protected</h2>
            <p className="mt-1 text-xs leading-5 text-amber-900">MatMove is reviewing the existing cash-ride fee and handover record. Do not send another payment or repeat the cash handover while this case is being checked.</p>
          </div>
        </div>
      </section>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      {loaded && !error && cases.length === 0 && (
        <section className="rounded-2xl border border-emerald-100 bg-white p-7 text-center shadow-sm">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><ShieldCheck size={23}/></span>
          <h2 className="mt-3 font-extrabold text-slate-900">No cash cases need review</h2>
          <p className="mt-1 text-sm text-slate-500">Any cash-payment case that requires attention will appear here automatically.</p>
        </section>
      )}

      {cases.map(row => {
        const driverConfirmed = participantStatus(row, 'driver');
        const customerConfirmed = participantStatus(row, 'rider');
        return (
          <article key={row.id} className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-800"><Banknote size={20}/></span>
                <div className="min-w-0">
                  <h2 className="font-extrabold text-slate-950">Cash ride · Needs review</h2>
                  <p className="mt-1 break-all text-[11px] text-slate-500">Reference {row.id}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{dateLabel(row.created_at)}</p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">In review</span>
            </div>
            <div className="space-y-3 p-4">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Recorded fare</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-950">SLE {Number(row.fare_amount || 0).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Cash handover</p>
                  <p className="mt-1 text-sm font-bold text-slate-800">{driverConfirmed && customerConfirmed ? 'Both confirmations received' : 'Confirmation record under review'}</p>
                </div>
              </div>
              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Trip route</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">{row.pickup_location || 'Pickup not recorded'}</p>
                <p className="my-1 text-xs text-slate-400">to</p>
                <p className="text-sm font-semibold text-slate-900">{row.destination_location || 'Destination not recorded'}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-slate-500">{role === 'merchant' ? 'Your cash record' : 'Your handover record'}</p>
                  <p className="mt-1 font-bold text-slate-800">{customerConfirmed ? 'Confirmed' : 'Being checked'}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-slate-500">Driver cash record</p>
                  <p className="mt-1 font-bold text-slate-800">{driverConfirmed ? 'Confirmed' : 'Being checked'}</p>
                </div>
              </div>
              <p className="text-xs leading-5 text-slate-500">This screen is for reviewing the original case only. No additional payment, cancellation or refund is available until MatMove completes its verification.</p>
            </div>
          </article>
        );
      })}
    </main>
  );
}
