import {useTripRequest} from '@/lib/useTripRequest';
import ActiveTripMap from '@/components/ActiveTripMap';
import VehicleArtwork, { resolveVehicleKind } from '@/components/VehicleArtwork';
import {MerchantProductCatalog, catalogMoney} from '@/components/ProductCatalog';

import FareNegotiation from '@/components/FareNegotiation';
import { useCustomerActiveRide } from '@/lib/useRideNegotiation';


import WalletCardsView from '@/components/WalletCards';
import TransferRecipientPicker from '@/components/TransferRecipientPicker';
import TransactionHistory from '@/components/TransactionHistory';

import TripHistory from '@/components/TripHistory';
import CashPaymentReview from '@/components/CashPaymentReview';
import HistoryDateFilter from '@/components/HistoryDateFilter';

import PayoutPanel from '@/components/PayoutPanel';
import ReceiveMoneyPanel from '@/components/ReceiveMoneyPanel';
import { useEffect, useState, useRef, useCallback } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { RideLocationPicker, TripLocations } from '@/components/RideLocationPicker';
import { WalletTopUp } from '@/components/WalletTopUp';
import { TransactionModal } from '@/components/TransactionModal';
import { useWalletAccess } from '@/lib/useWalletAccess';
import { walletFetch } from '@/lib/apiFetch';
import { updateRide, readRidePayment } from '@/services/rideService';
import {
  Store, Plus, Package, X, MapPin,
  Car, CalendarClock, Phone, Minus, Smartphone,
  ArrowDownLeft, ArrowUpRight, Users, ArrowRight,
  Trash2, Wallet, Activity, Copy, Check, Share2,
  Image as ImageIcon, User, MessageCircle, ShieldCheck, Banknote
} from 'lucide-react';

type ServiceType = 'delivery' | 'ride' | 'scheduled';
type VehicleType = 'keke' | 'bike' | 'car' | 'van';

export function MerchantDashboard(props: any) {
  if (props.activeSection === 'inventory') return <MerchantInventory profile={props.profile} />;
  if (props.activeSection === 'trips') return <MerchantTrips profile={props.profile} onResume={props.onResumeTrip} />;
  return <MerchantMain key={props.profile.id} {...props} />;
}

function MerchantMain({ profile, wallet, activeSection, resumeTripId, onOpenTrips, onBack }: any) {
  const [sleWallet, setSleWallet] = useState<any>(wallet);
  const [rideNotice, setRideNotice] = useState('');
  const [walletNotice, setWalletNotice] = useState('');
  const balanceBusy = useRef(false);
  const setupBusy = useRef(false);
  const [isSettingUpWallet, setIsSettingUpWallet] = useState(false);
  const [walletSetupError, setWalletSetupError] = useState('');
  const [usdWallet, setUsdWallet] = useState<any>(null);
  const [walletsLoaded, setWalletsLoaded] = useState(false);
  const usdSetupBusy = useRef(false);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [txFilter, setTxFilter] = useState<'recent' | 'all'>('recent');
  const [isCreatingUsd, setIsCreatingUsd] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [cashReviewOpen, setCashReviewOpen] = useState(false);
  const walletTransactionsRef = useRef<HTMLDivElement>(null);

  const [pricingRates, setPricingRates] = useState<any>({ car: { min: 30, perKm: 8 }, bike: { min: 15, perKm: 3 }, keke: { min: 20, perKm: 5 }, van: { min: 50, perKm: 15 } });
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [pickupCoords, setPickupCoords] = useState<[number, number] | null>(null);
  const [destinationCoords, setDestinationCoords] = useState<[number, number] | null>(null);

  const [requestedVehicleType] = useState<VehicleType | null>(() => {
    try {
      const requested = sessionStorage.getItem('matmove:requested-vehicle-type') || localStorage.getItem('matmove:requested-vehicle-type');
      if (requested === 'keke' || requested === 'bike' || requested === 'car' || requested === 'van') {
        sessionStorage.removeItem('matmove:requested-vehicle-type');
        localStorage.removeItem('matmove:requested-vehicle-type');
        return requested;
      }
    } catch { /* Merchant ride booking remains available with its default vehicle. */ }
    return null;
  });
  const [serviceType,setServiceType] = useState<ServiceType>(requestedVehicleType === 'van' ? 'delivery' : 'ride');
  const [vehicleType, setVehicleType] = useState<VehicleType>(requestedVehicleType || 'car');
  const [offerAmount, setOfferAmount] = useState('');
  const [tripDistanceKm, setTripDistanceKm] = useState<number | null>(null);
  const [scheduledTime, setScheduledTime] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);
  const tripRequest=useTripRequest(profile.id);
  const [cancellingRequestId,setCancellingRequestId]=useState<string|null>(null);
  const handleCancelCustomerRequest=async(id:string)=>{
    if(cancellingRequestId)return;
    setCancellingRequestId(id);setRideNotice('');
    try{
      const result=await updateRide('cancel',id);
      if(result.booking)setActiveBooking(result.booking);
      retryTrip();
      setRideNotice(result.pending?'Cancellation received. Any required refund is still being verified. Keep this same request open and do not submit another payment.':result.message||'Request cancellation verified.');
    }catch(error:any){setRideNotice(error?.message||'Cancellation could not be verified. Refresh this original request before trying again.');}
    finally{setCancellingRequestId(null);}
  };

  const [passengerCount,setPassengerCount]=useState(1);
  const [passengerName,setPassengerName]=useState('');
  const [routeEditing,setRouteEditing]=useState(true);
  const [paymentMethod,setPaymentMethod]=useState<'digital'|'cash'>('digital');
  const [cashConfigLoading,setCashConfigLoading]=useState(true);
  const [cashEnabled,setCashEnabled]=useState(false);
  const [cashAccountsVerified,setCashAccountsVerified]=useState(false);
  const { booking: activeBooking, setBooking: setActiveBooking, loading: tripLoading, error: tripError, retry: retryTrip, applySnapshot: applyFareSnapshot, hasUnfinishedBookings, hasCashReviewCases, canCreate: canCreateTrip } = useCustomerActiveRide(profile.id, resumeTripId || null);

  const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
  const [isPayoutModalOpen, setIsPayoutModalOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [networkProvider, setNetworkProvider] = useState<'orange' | 'afrimoney'>('orange');
  const [isProcessingPayout, setIsProcessingPayout] = useState(false);




  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isGetPaidOpen, setIsGetPaidOpen] = useState(false);

  useEffect(() => {
    if (!isLoadModalOpen && !isPayoutModalOpen && !isTransferModalOpen) return;
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
    };
  }, [isLoadModalOpen, isPayoutModalOpen, isTransferModalOpen]);
  const [transferAmount, setTransferAmount] = useState('');
  const [transferCurrency, setTransferCurrency] = useState<'SLE' | 'USD'>('SLE');
  const [transferError, setTransferError] = useState('');
  const [transferNotice, setTransferNotice] = useState('');
  const [transferRecipient, setTransferRecipient] = useState('');
  const [transferRecipientDetails, setTransferRecipientDetails] = useState<any>(null);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [isProcessingTransfer, setIsProcessingTransfer] = useState(false);

  // Confirmation Modal
  const [paymentModalData, setPaymentModalData] = useState<any>(null);
  const [showPolicy, setShowPolicy] = useState(false);

  const { frozen: isFrozen, approved: isApproved } = useWalletAccess(profile.id);
  const canTransact = !isFrozen && isApproved;
  const monimeAccountId = sleWallet?.monime_account_id || sleWallet?.metadata?.monime_account_id || 'Pending Setup';

  useEffect(() => {
    if (tripDistanceKm === null) return;
    const rate = pricingRates[vehicleType] || { min: 15, perKm: 3 };
    setOfferAmount(Math.max(rate.min, Math.ceil((rate.min + tripDistanceKm * rate.perKm) / 5) * 5).toString());
  }, [tripDistanceKm, vehicleType, pricingRates]);

  useEffect(() => {
    let live=true;
    setCashConfigLoading(true);
    void walletFetch('/api/accept-ride-escrow?action=cash_config', {}).then(({response,data,finish})=>{
      if(!response.ok)throw new Error('Cash configuration unavailable.');
      finish();
      if(live){setCashEnabled(data?.enabled===true&&data?.accountsVerified===true);setCashAccountsVerified(data?.accountsVerified===true);}
    }).catch(()=>{if(live){setCashEnabled(false);setCashAccountsVerified(false);}}).finally(()=>{if(live)setCashConfigLoading(false);});
    supabase.from('pricing_settings').select('*').then(({ data }) => {
      if (data?.length) {
        const rates: any = {};
        data.forEach(r => { rates[r.vehicle_type] = { min: Number(r.min_fare), perKm: Number(r.per_km_rate) }; });
        setPricingRates(rates);
      }
    });
    if (profile?.id && !localStorage.getItem(`matmove_policy_${profile.id}`)) setShowPolicy(true);
    return ()=>{live=false;};
  }, [profile?.id]);

  const handleAcceptPolicy = () => { localStorage.setItem(`matmove_policy_${profile.id}`, 'true'); setShowPolicy(false); };

  const fetchLiveBalance = useCallback(async () => {
    if (!profile?.id || balanceBusy.current) return;
    balanceBusy.current = true;
    try {
      const { response, data } = await walletFetch('/api/get-live-wallet', {});
      if (!response.ok) throw new Error(data.error || 'Unable to read wallet balances.');
      setSleWallet(data.sleWallet ?? null);
      setUsdWallet(data.usdWallet ?? null);
      setWalletsLoaded(true);
      if (data.transactions) setTransactions(data.transactions);
      setWalletNotice(data.sleWallet?.balanceAvailable === false ? data.sleWallet.balanceError || 'Balance unavailable.' : (data.warnings || []).join(' '));
    } catch (err: any) {
      setWalletNotice(err.message || 'Wallet refresh failed.');
      setSleWallet((previous: any) => previous ? { ...previous, balanceAvailable: false } : null);
    } finally {
      balanceBusy.current = false;
    }
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id) return;
    void walletFetch('/api/get-live-wallet', { action: 'sync_account_labels' }).catch(() => {});
  }, [profile?.id]);

  const hasSleAccount = /^fac-[A-Za-z0-9_-]+$/.test(String(sleWallet?.monime_account_id || sleWallet?.metadata?.monime_account_id || ''));
  const setupSleWallet = async () => {
    if (!canTransact || setupBusy.current) return;
    setupBusy.current = true;
    setIsSettingUpWallet(true);
    setWalletSetupError('');
    try {
      // Reuse the authenticated account reference and request key on every retry.
      const { response, data, finish } = await walletFetch('/api/create-monime-wallet', {});
      if (!response.ok || !/^fac-[A-Za-z0-9_-]+$/.test(String(data.wallet?.monime_account_id || ''))) {
        throw new Error(data.error || 'Wallet setup was not confirmed. Retry without creating another account.');
      }
      finish();
      setSleWallet({ ...data.wallet, balance: null, balanceAvailable: false });
      await fetchLiveBalance();
    } catch (error: any) {
      setWalletSetupError(error.message || 'Wallet setup is unavailable. Please retry.');
    } finally { setupBusy.current = false; setIsSettingUpWallet(false); }
  };

  useEffect(() => {
    if (canTransact && !hasSleAccount) void setupSleWallet();
    // One automatic attempt when access becomes available; failures use explicit Retry.
  }, [profile?.id, canTransact]);

  const walletSetupPanel = canTransact && !hasSleAccount ? <section role="status" className="m-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-950">
    <p className="font-bold">{isSettingUpWallet ? 'Setting up your SLE wallet…' : 'Finish wallet setup'}</p>
    <p className="mt-1 text-sm">Your dashboard is available. Loading becomes available when your wallet account is ready.</p>
    {walletSetupError && <p role="alert" className="mt-2 text-red-700">{walletSetupError}</p>}
    <button type="button" disabled={isSettingUpWallet} onClick={() => void setupSleWallet()} className="mt-3 rounded-xl bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50">{isSettingUpWallet ? 'Setting up…' : 'Retry wallet setup'}</button>
  </section> : null;

  useEffect(() => { void fetchLiveBalance(); }, [fetchLiveBalance]);

  const handleCopy = async (id: string) => {
    if (!id || id === 'Pending Setup') return;
    try { await navigator.clipboard.writeText(id); setCopiedId(id); window.setTimeout(() => setCopiedId(null), 2000); } catch { alert(`Account ID: ${id}`); }
  };



  useEffect(() => {
    if (!profile?.id) return;
    let active = true;
    let queuedRefresh = false;

    const refresh = () => {
      if (!active || document.visibilityState !== 'visible') return;
      if (balanceBusy.current) {
        queuedRefresh = true;
        return;
      }
      void fetchLiveBalance().finally(() => {
        if (active && queuedRefresh && document.visibilityState === 'visible') {
          queuedRefresh = false;
          refresh();
        }
      });
    };

    // Wallet rows update through Realtime; this slower poll is a recovery path.
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);

    const channel = supabase
      .channel('merchant-wallet-balance:' + profile.id)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'wallets',
        filter: 'user_id=eq.' + profile.id,
      }, refresh)
      .subscribe();

    return () => {
      active = false;
      queuedRefresh = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      void supabase.removeChannel(channel);
    };
  }, [profile?.id]);

  const hasUsdAccount = /^fac-[A-Za-z0-9_-]+$/i.test(String(usdWallet?.monime_account_id || usdWallet?.metadata?.monime_account_id || ''));
  const handleCreateUsdWallet = useCallback(async () => {
    if (!canTransact || usdSetupBusy.current) { if (!canTransact) setWalletNotice('Approval pending or wallet unavailable.'); return; }
    usdSetupBusy.current = true;
    setIsCreatingUsd(true);
    try {
      const { response, data, finish } = await walletFetch('/api/create-usd-wallet', {});
      const accountId = String(data?.wallet?.monime_account_id || data?.wallet?.metadata?.monime_account_id || '');
      if (!response.ok || data?.wallet?.currency !== 'USD' || !/^fac-[A-Za-z0-9_-]+$/i.test(accountId)) {
        throw new Error(data?.error || 'USD wallet setup was not confirmed. Refresh and retry.');
      }
      finish();
      setUsdWallet({ ...data.wallet, monime_account_id: accountId, balance: null, balanceAvailable: false });
      await fetchLiveBalance();
      setWalletNotice('USD wallet is ready.');
    } catch (err: any) { setWalletNotice(err.message || 'Unable to create USD wallet.'); }
    finally { usdSetupBusy.current = false; setIsCreatingUsd(false); }
  }, [canTransact, fetchLiveBalance]);

  useEffect(() => {
    if (walletsLoaded && canTransact && !hasUsdAccount) void handleCreateUsdWallet();
  }, [walletsLoaded, canTransact, hasUsdAccount, handleCreateUsdWallet]);

  const handleDispatchDelivery = async () => {
    if (tripLoading || tripError || activeBooking || !canCreateTrip || isRequesting) return;
    let recoveredSavedRequest = false;
    if (tripRequest.retained) {
      try {
        const restored = await tripRequest.restore();
        recoveredSavedRequest = true;
        if (restored) {
          setActiveBooking(restored);
          setRideNotice('An earlier request is still active. Open Trips to review that exact booking before making another one.');
          onOpenTrips?.(restored.id);
          return;
        }
      } catch (error: any) {
        setRideNotice(error?.message || 'The earlier request could not be verified. Open Trips before trying again.');
        onOpenTrips?.();
        return;
      }
    }
    if (tripRequest.error && !recoveredSavedRequest) return;
    if (!pickupCoords || !destinationCoords) return alert('Choose pickup and destination using search or map pins.');
    if (serviceType === 'scheduled' && !scheduledTime) return alert('Select a time for your scheduled request.');

    if(!Number.isInteger(passengerCount)||passengerCount<1||passengerCount>3||(passengerName.trim()&&passengerName.trim().length<2)) {setRideNotice('Choose one to three passengers and check the optional passenger name.');return;}
    const finalAmount = Number(offerAmount);
    if (!/^\d+(\.\d{1,2})?$/.test(offerAmount.trim()) || !Number.isFinite(finalAmount) || finalAmount <= 0 || finalAmount > 1000000) return alert('Enter and review a positive fare with at most two decimal places, up to SLE 1,000,000.');
    const minimumFare = pricingRates[vehicleType]?.min || 1;
    if (finalAmount < minimumFare) { setRideNotice(`Minimum fare for ${vehicleType.toUpperCase()} is SLE ${minimumFare}.`); return; }
    if (serviceType === 'scheduled' && (!Number.isFinite(Date.parse(scheduledTime)) || Date.parse(scheduledTime) <= Date.now())) return alert('Choose a future scheduled time.');

    if (serviceType === 'ride' && paymentMethod === 'cash' && !cashEnabled) { setRideNotice('Physical cash rides are unavailable until MatMove verifies both dedicated Monime fee accounts and enables cash collection.'); return; }
    if (paymentMethod !== 'cash' && Number(sleWallet?.balance || 0) < finalAmount) { setRideNotice(`Insufficient balance. You need SLE ${finalAmount} for this request.`); return; }

    setIsRequesting(true);
    try {
      const data=await tripRequest.submit({client_version:1,payment_method:serviceType==='ride'?paymentMethod:'digital',service_type:serviceType,vehicle_type:vehicleType,pickup_location:pickup,destination_location:destination,fare_amount:finalAmount.toFixed(2),scheduled_time:serviceType==='scheduled'?new Date(scheduledTime).toISOString():null,passenger_count:passengerCount,passenger_name:passengerName.trim()||null,pickup_pin:{lat:pickupCoords[1],lng:pickupCoords[0]},destination_pin:{lat:destinationCoords[1],lng:destinationCoords[0]}});
      setActiveBooking(data);
      onOpenTrips?.(data.id);
    } catch (err: any) { alert(err.message); } finally { setIsRequesting(false); }
  };

  const cancelTrip = async () => {
    if (!activeBooking || isRequesting) return;
    setIsRequesting(true); setRideNotice('');
    try {
      const result = await updateRide('cancel', activeBooking.id);
      setRideNotice(result.pending ? 'Refund is processing. The cancellation is not settled yet.' : 'Trip cancelled. Any held fare has been returned to your wallet.');
      setActiveBooking(result.pending ? { ...activeBooking, ...result.booking } : result.booking);
      if (!result.pending) setPaymentModalData(null);
      await fetchLiveBalance();
    } catch (err: any) { setRideNotice(err.message); }
    finally { setIsRequesting(false); }
  };

  const handleCashRideConfirmation = async () => {
    if (!activeBooking || activeBooking.payment_method !== 'cash' || isRequesting) return;
    setIsRequesting(true); setRideNotice('');
    try {
      const result = await updateRide('cash_confirm', activeBooking.id);
      const payment = result.payment || activeBooking.cashPayment;
      if (payment?.status === 'settled' && result.success === true && result.pending === false) {
        setRideNotice('Cash handover confirmed by both parties. MatMove fee capture is verified and the cash ride is settled.');
        setActiveBooking(null);
      } else {
        setRideNotice(payment?.driverCashConfirmed && payment?.riderCashConfirmed ? 'Both cash handover confirmations are recorded. MatMove fee capture is being verified.' : 'Cash handover confirmation is recorded. The assigned driver must also confirm receipt before MatMove captures its reserved fee.');
        setActiveBooking({ ...activeBooking, ...(result.booking || {}), cashPayment:payment });
      }
      await fetchLiveBalance();
    } catch (err: any) { setRideNotice(err.message || 'Cash handover confirmation could not be verified.'); }
    finally { setIsRequesting(false); }
  };

  const executeRidePayment = async () => {
    if (!activeBooking || isRequesting) return;
    setIsRequesting(true); setRideNotice('');
    try {
      const result = await updateRide('complete', activeBooking.id);
      if (!result.pending && result.payment?.settled !== true) throw new Error('Driver credit is not confirmed. Do not make a new payment.');
      const driverLeg = result.payment?.transfers?.find((leg: any) => leg.kind === 'driver');
      setRideNotice(result.pending ? 'Driver credit is processing; the trip is not completed yet. Check again.' :`Driver credited SLE ${Number(result.payment.driverEarnings).toFixed(2)}. Receipt: ${driverLeg?.transferId}.`);
      setActiveBooking(result.pending ? { ...activeBooking, ...result.booking } : result.booking);
      if (!result.pending) setPaymentModalData(null);
      await fetchLiveBalance();
    } catch (err: any) { setRideNotice(err.message); }
    finally { setIsRequesting(false); }
  };

  const handleOpenPaymentModal = async () => {
    if (!activeBooking || isRequesting) return;
    setIsRequesting(true); setRideNotice('');
    try {
      const result = await readRidePayment(activeBooking.id);
      if (!result.payment?.holdConfirmed) throw new Error('This trip has no verified escrow receipt. Support must reconcile it before payment.');
      setPaymentModalData({ driverAccountId: result.payment.driverAccountId,
        driverName: activeBooking.driver?.full_name || 'Driver', amount: result.payment.fare,
        driverEarnings: result.payment.driverEarnings, platformFee: result.payment.platformFee });
    } catch (err: any) { setRideNotice(err.message); }
    finally { setIsRequesting(false); }
  };

  const closeModals = () => {
    if (isProcessingPayout || isProcessingTransfer) return;
    setIsLoadModalOpen(false); setIsPayoutModalOpen(false); setIsTransferModalOpen(false);
    setPayoutAmount(''); setPayoutPhone(''); setTransferAmount(''); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false); setTransferError(''); setTransferNotice('');
  };



  const executeTransfer = async () => {
    if (isProcessingTransfer) return;
    if (!canTransact) return setTransferError('Wallet access is unavailable.');
    if (!/^fac-[A-Za-z0-9_-]+$/.test(transferRecipient.trim())) return setTransferError('Enter the recipient MatMove account ID.');

    setIsProcessingTransfer(true); setTransferError(''); setTransferNotice('');
    try {
      const { response, data, finish } = await walletFetch('/api/create-monime-transfer', { amount: transferAmount, currency: transferCurrency, recipientAccountId: transferRecipient.trim() });
      if (!response.ok) throw new Error(data.error || 'Transfer could not be submitted.');
      const status = data.data?.status;
      setTransferNotice(status === 'completed' ? 'Transfer completed.' : `Transfer ${status || 'submitted'}. Do not create another payment while this transfer is pending.`);
      if (status === 'completed' || status === 'failed') { finish(); setTransferAmount(''); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false); }
      await fetchLiveBalance();
    } catch (err: any) { setTransferError(err.message || 'Transfer could not be submitted.'); } finally { setIsProcessingTransfer(false); }
  };

  const walletCards = (
    <WalletCardsView
      sleWallet={sleWallet}
      usdWallet={usdWallet}
      role="merchant"
      refresh={fetchLiveBalance}
      createUsd={handleCreateUsdWallet}
      creatingUsd={isCreatingUsd}
      isFrozen={isFrozen}
      isApproved={isApproved}
      canAddMoney={canTransact && hasSleAccount && !isSettingUpWallet}
      canSendMoney={canTransact && hasSleAccount && !isSettingUpWallet}
      canWithdraw={canTransact && hasSleAccount && !isSettingUpWallet}
      onAddMoney={() => setIsLoadModalOpen(true)}
      onSendMoney={() => setIsTransferModalOpen(true)}
      onWithdraw={() => setIsPayoutModalOpen(true)}
      onGetPaid={() => setIsGetPaidOpen(true)}
    />
  );

  const validTransactions = Array.isArray(transactions) ? transactions : [];
  const displayedTransactions = txFilter === 'recent' ? validTransactions.slice(0, 5) : validTransactions;

  return (
    <div className="mm-merchant-workspace min-h-screen flex-1 bg-slate-50">
      <header className={`mm-role-header sticky top-0 z-20 flex flex-nowrap items-center justify-between gap-2 border-b bg-white px-3 py-2 shadow-sm sm:px-6 sm:py-4 ${activeSection === 'wallet' || activeSection === 'home' || activeSection === 'ride' ? 'hidden' : ''}`}>
        <div className="flex min-w-0 flex-1 items-center gap-2"><div className="shrink-0 rounded-xl bg-orange-100 p-2 text-orange-600"><Store size={18} /></div><h2 className="min-w-0 truncate text-xs font-bold text-slate-900 sm:text-base">{profile?.business_name || profile?.full_name || 'Merchant Store'}</h2></div>
        <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          {!canTransact ? <span className="rounded-xl border border-red-200 bg-red-100 px-2 py-2 text-[10px] font-bold text-red-700 sm:px-4 sm:text-xs"><span className="sm:hidden">{isFrozen ? 'Locked' : 'Pending'}</span><span className="hidden sm:inline">{isFrozen ? 'Wallet unavailable' : 'Approval pending'}</span></span> : (
            <><button type="button" aria-label="Load wallet" title="Load wallet" onClick={() => setIsLoadModalOpen(true)} disabled={!hasSleAccount || isSettingUpWallet} className="flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-lg bg-blue-600 px-2 text-xs font-bold text-white disabled:opacity-50 sm:px-3"><ArrowDownLeft size={17} className="sm:hidden"/><span className="hidden sm:inline">Load</span></button><button type="button" aria-label="Withdraw from wallet" title="Withdraw" onClick={() => setIsPayoutModalOpen(true)} disabled={!hasSleAccount || isSettingUpWallet} className="flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 text-xs font-bold text-white disabled:opacity-50 sm:px-3"><ArrowUpRight size={17} className="sm:hidden"/><span className="hidden sm:inline">Withdraw</span></button><button type="button" aria-label="Transfer between wallets" title="Transfer" onClick={() => setIsTransferModalOpen(true)} disabled={!hasSleAccount || isSettingUpWallet} className="flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2 text-xs font-bold text-white disabled:opacity-50 sm:px-3"><Smartphone size={17} className="sm:hidden"/><span className="hidden sm:inline">Transfer</span></button></>
          )}
        </div>
      </header>
      {walletSetupPanel}
      {((rideNotice&&!tripRequest.retained)||walletNotice) && <div role="status" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">{rideNotice&&!tripRequest.retained&&<p>{rideNotice}</p>}{walletNotice&&<p>{walletNotice}</p>}</div>}
      {activeSection==='home'&&tripRequest.retained&&<section role="status" className="m-3 space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4"><div><p className="font-extrabold text-amber-950">An earlier request needs checking</p><p className="mt-1 text-sm text-amber-900">MatMove retained the original request reference. Open Trips to check that exact booking before attempting another request.</p></div><button type="button" onClick={()=>onOpenTrips?.()} className="min-h-11 rounded-xl bg-amber-900 px-4 font-bold text-white">Go to Trips</button></section>}
      {activeSection==='home'&&tripRequest.error&&!tripRequest.retained&&<p role="alert" className="m-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{tripRequest.error}</p>}
      {activeSection === 'home' && hasUnfinishedBookings && !activeBooking && !hasCashReviewCases && (
        <section className="m-3 rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <h2 className="font-bold text-blue-950">You have an unfinished request</h2>
          <p className="mt-1 text-sm text-blue-900">Existing requests are kept in Trips, separate from creating another request. Open Trips to review the original delivery or ride, verify payment status and continue that same request.</p>
          <button type="button" onClick={() => onOpenTrips?.()} className="mt-3 min-h-11 rounded-xl bg-blue-700 px-4 font-bold text-white">Open Trips</button>
        </section>
      )}
      {(activeSection === 'home' || activeSection === 'ride') && (activeBooking || (pickupCoords && destinationCoords && !routeEditing)) && (
        <div className="relative flex min-h-[100dvh] min-w-0 flex-col gap-0 overflow-visible">
          <div className={activeSection === 'ride' ? "fixed inset-x-0 bottom-0 z-40 mx-auto max-h-[min(68dvh,700px)] w-full max-w-none min-w-0 overflow-y-auto overscroll-contain rounded-t-[2rem] border border-white/90 bg-white/95 px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-18px_50px_rgba(15,23,42,.2)] backdrop-blur-2xl space-y-4 sm:px-6" : "relative z-30 mx-auto w-full max-w-5xl min-w-0 rounded-t-[2rem] border border-slate-200 bg-white px-4 pb-5 pt-4 shadow-sm space-y-4 sm:px-6"}>

            <div><p className="text-[11px] font-extrabold uppercase tracking-[.18em] text-emerald-700">Move around Freetown</p><h3 className="mt-1 text-lg font-black text-slate-950">{activeBooking ? (activeBooking.status==='accepted'?'Driver accepted · arriving':activeBooking.status==='in_progress'?'Trip in progress':'Your active request') : serviceType==='ride'?'Plan your ride':serviceType==='scheduled'?'Schedule your ride':'Plan your delivery'}</h3><p className="mt-1 text-sm text-slate-500">Choose your service, set your route and review your fare.</p></div>
            {tripError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{tripError}<button type="button" onClick={retryTrip} className="min-h-11 px-2 font-bold underline">Retry active trip</button></p>}
              {tripError && !activeBooking ? null : !activeBooking ? (
              <>
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1.5" aria-label="Choose a booking service">
                  <button type="button" onClick={() => setServiceType('ride')} aria-pressed={serviceType==='ride'} className={`flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-xl px-2 py-3 text-xs font-extrabold transition ${serviceType==='ride'?'bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-100':'text-slate-500 hover:bg-white/70'}`}><Car size={16}/>Ride</button>
                  <button type="button" onClick={() => setServiceType('delivery')} aria-pressed={serviceType==='delivery'} className={`flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-xl px-2 py-3 text-xs font-extrabold transition ${serviceType==='delivery'?'bg-white text-orange-700 shadow-sm ring-1 ring-orange-100':'text-slate-500 hover:bg-white/70'}`}><Package size={16}/>Delivery</button>
                  <button type="button" onClick={() => setServiceType('scheduled')} aria-pressed={serviceType==='scheduled'} className={`flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-xl px-2 py-3 text-xs font-extrabold transition ${serviceType==='scheduled'?'bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-100':'text-slate-500 hover:bg-white/70'}`}><CalendarClock size={16}/>Schedule</button>
                </div>
                <div className="space-y-3">
                  <div><div className="mb-2 flex items-center justify-between"><span className="text-xs font-extrabold text-slate-800">Choose your vehicle</span><span className="text-[10px] font-semibold text-slate-400">Tap to select</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(['keke','bike','car','van'] as const).map(v=>{
                      const label=v==='bike'?'Bike':v==='keke'?'Keke':v==='car'?'Car':'Van';
                      const art=v==='keke'?'/matmove-keke.svg':v==='bike'?'/matmove-bike.svg':v==='car'?'/matmove-car.svg':'/matmove-van.svg';
                      const selected=vehicleType===v;
                      const detail=v==='keke'?'City three-wheeler':v==='bike'?'Quick solo ride':v==='car'?'Comfort ride':'Extra space';
                      return <button key={v} type="button" onClick={()=>setVehicleType(v)} aria-label={`Choose ${label}`} aria-pressed={selected}
                        className={`group relative flex min-h-[132px] flex-col items-center justify-between overflow-hidden rounded-2xl border px-2 py-2.5 text-center transition duration-200 ${selected?'border-emerald-400 bg-gradient-to-br from-emerald-50 via-white to-sky-50 shadow-[0_8px_24px_rgba(5,150,105,.12)] ring-1 ring-emerald-200':'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md'}`}>
                        <span className="relative flex h-[76px] w-full items-center justify-center rounded-xl"><VehicleArtwork type={v} variant="compact" className="h-full w-full rounded-xl"/>{selected&&<span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm"><Check size={12} strokeWidth={3}/></span>}</span>
                        <span className="mt-1 block text-xs font-black text-slate-900">{label}</span><span className="block text-[9px] font-medium text-slate-400">{detail}</span>
                      </button>;
                    })}
                  </div></div>
                </div>
                <p className="text-xs leading-5 text-slate-500">Choose pickup and destination on the map. MatMove will preview the route and estimate the fare.</p>
                <div className="mb-2">
                  <div className="mb-2 flex items-end justify-between gap-3"><div><label className="block text-xs font-extrabold text-slate-800">Who is travelling?</label><p className="mt-1 text-[10px] text-slate-500">Choose up to three passengers</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-500">Max 3</span></div>
                  <div className="grid grid-cols-3 gap-2">{[1,2,3].map(count=><button key={count} type="button" onClick={()=>setPassengerCount(count)} aria-pressed={passengerCount===count}
                    className={`flex min-h-[94px] flex-col items-center justify-center gap-2 rounded-2xl border p-2 transition duration-200 ${passengerCount===count?'border-emerald-400 bg-gradient-to-br from-emerald-50 to-white text-emerald-900 shadow-[0_8px_20px_rgba(5,150,105,.1)] ring-1 ring-emerald-200':'border-slate-200 bg-white text-slate-600 hover:border-emerald-200 hover:shadow-sm'}`}>
                    <span className="flex h-8 items-end justify-center gap-0.5" aria-hidden="true">{Array.from({length:count},(_,index)=><svg key={index} viewBox="0 0 22 30" className="h-7 w-5" fill="none"><circle cx="11" cy="6" r="4" fill={passengerCount===count?'#07865f':'#8193a3'}/><path d="M5 27v-7c0-4 2-7 6-7s6 3 6 7v7M3 21h16M8 15l-3 6m9-6 3 6" stroke={passengerCount===count?'#07865f':'#8193a3'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>)}</span>
                    <span className="text-xs font-black">{count} {count===1?'passenger':'passengers'}</span><span className="text-[9px] font-semibold text-slate-400">{count===1?'Solo trip':count===2?'Two travelling':'Small group'}</span>
                  </button>)}</div>
                  <label className="mt-3 block text-xs font-bold text-slate-700">Passenger name (optional)<input aria-label="Passenger name" maxLength={120} value={passengerName} onChange={e=>setPassengerName(e.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm"/></label>
                </div>
                {serviceType==='ride'&&<div hidden={routeEditing} className="rounded-2xl border border-slate-200 bg-white p-3"><p className="mb-2 text-xs font-extrabold text-slate-800">Payment method</p><div className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={paymentMethod==='digital'} onClick={()=>setPaymentMethod('digital')} className={`min-h-11 rounded-xl border text-sm font-bold ${paymentMethod==='digital'?'border-emerald-500 bg-emerald-50 text-emerald-800':'border-slate-200 text-slate-600'}`}>Digital · full fare escrow</button><button type="button" aria-pressed={paymentMethod==='cash'} disabled={cashConfigLoading||!cashEnabled} onClick={()=>setPaymentMethod('cash')} className={`min-h-11 rounded-xl border text-sm font-bold disabled:opacity-40 ${paymentMethod==='cash'?'border-emerald-500 bg-emerald-50 text-emerald-800':'border-slate-200 text-slate-600'}`}>Cash</button></div>{cashConfigLoading ? <p className="mt-2 text-xs text-slate-500">Checking cash collection readiness…</p> : !cashEnabled ? <p className="mt-2 text-xs text-amber-800">{cashAccountsVerified?'Monime accounts are verified, but cash collection is not enabled yet.':'Physical cash rides remain disabled until both dedicated Monime fee accounts are verified.'}</p> : null}{serviceType === 'ride' && paymentMethod === 'cash' && <p className="mt-2 text-xs text-slate-500">The 15% MatMove fee is reserved digitally. The driver and merchant must both confirm the physical cash handover.</p>}</div>}
                <div hidden={routeEditing} className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm">
                  <div className="mb-2 flex items-center gap-2"><label className="text-xs font-extrabold text-slate-700">Total Fare (SLE)</label><input aria-label="Total fare in SLE" type="number" min="0" step="0.01" value={offerAmount} onChange={e=>setOfferAmount(e.target.value)} className="w-full bg-transparent pr-2 text-right text-lg font-bold text-slate-900 outline-none" placeholder="Amount"/></div>
                  <div className="flex gap-1 justify-end"><button type="button" onClick={()=>setOfferAmount(previous=>Math.max(pricingRates[vehicleType]?.min||1,Number(previous||0)-5).toString())} className="flex h-8 w-8 items-center justify-center rounded-lg border bg-white text-slate-600"><Minus size={16}/></button><button type="button" onClick={()=>setOfferAmount(previous=>(Number(previous||0)+5).toString())} className="flex h-8 w-8 items-center justify-center rounded-lg border bg-white text-slate-600"><Plus size={16}/></button></div>
                  {Number(offerAmount)>0&&<div className="mt-3 flex justify-between rounded-xl border border-slate-100 bg-white p-2 text-[11px] font-bold shadow-sm"><span className="text-emerald-700">Driver earns: SLE {(Number(offerAmount)*.85).toFixed(2)}</span><span className="text-rose-600">Platform fee: SLE {(Number(offerAmount)*.15).toFixed(2)}</span></div>}
                </div>
                {serviceType==='scheduled'&&<label className="block text-xs font-bold text-slate-700">Schedule your trip<input type="datetime-local" value={scheduledTime} onChange={e=>setScheduledTime(e.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm"/></label>}
                <button type="button" onClick={()=>void handleDispatchDelivery()} disabled={isRequesting||tripLoading||!!tripError||routeEditing||!canCreateTrip||(!!tripRequest.error&&!tripRequest.retained)||!pickupCoords||!destinationCoords} className="w-full rounded-2xl bg-slate-900 py-4 font-bold text-white shadow-lg transition hover:bg-slate-800 disabled:opacity-50">{isRequesting?'Submitting…':serviceType==='delivery'?'Confirm Delivery Request':'Confirm Request'}</button>
              </>
            ) : (
              <div className="py-6 text-center">
                {['accepted', 'in_progress'].includes(activeBooking.status) ? (
                  <>
                    <VehicleArtwork
                      type={resolveVehicleKind(activeBooking.matmove_confirmed_vehicle_type||activeBooking.driver?.vehicle_type||activeBooking.vehicle_type||'car')}
                      variant="compact" animate={false} alt="Assigned vehicle"
                      className="mx-auto mb-3 h-16 w-40"
                    />
                    <h4 className="text-xl font-bold">{activeBooking.status === 'in_progress' ? 'Your trip is in progress' : 'Driver accepted · on the way'}</h4>
                    <div className="my-4 rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-left">
                      <p className="text-xs font-bold uppercase text-emerald-700">{activeBooking.status==='in_progress'?'Your driver':'Your driver is arriving'}</p>
                      <p className="mt-1 font-bold">{activeBooking.driver?.full_name || 'Driver details syncing…'}</p>
                      <p className="mt-1 text-xs font-semibold text-emerald-900">Driver vehicle: {String(activeBooking.matmove_confirmed_vehicle_type||activeBooking.driver?.vehicle_type||'Awaiting vehicle verification').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</p><p className="text-[11px] text-emerald-800">Requested vehicle: {String(activeBooking.vehicle_type||'Not recorded').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</p>
                      {String(activeBooking.driver?.phone||activeBooking.driver?.phone_number||'').trim()
                        ? <a href={`tel:${String(activeBooking.driver.phone||activeBooking.driver.phone_number).replace(/[^+0-9]/g,'')}`} className="mt-2 inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-bold text-emerald-800 underline"><Smartphone size={14}/>{activeBooking.driver.phone||activeBooking.driver.phone_number}</a>
                        : <p className="mt-2 text-xs text-amber-800">Driver phone is syncing. Pull to refresh in a moment.</p>}
                    </div>
                    {activeBooking.status === 'accepted' && <button onClick={cancelTrip} disabled={isRequesting} className="mb-4 text-red-600 font-bold">Cancel & Refund Held Fare</button>}
                    {activeBooking.status === 'in_progress' && (
                      <div className="mt-4 mb-6 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm text-left">
                        <h5 className="font-bold text-slate-900 border-b pb-2 mb-2 flex items-center gap-2"><ShieldCheck size={16} className="text-orange-600" />Payment Breakdown</h5>
                        <div className="flex justify-between mb-1"><span className="text-slate-500">Total Fare (in Escrow)</span><span className="font-bold text-slate-900">SLE {activeBooking.fare_amount}</span></div>
                        <div className="flex justify-between mb-1"><span className="text-slate-500">Driver Take-Home (85%)</span><span className="font-bold text-emerald-600">SLE {(activeBooking.fare_amount * 0.85).toFixed(2)}</span></div>
                        <div className="flex justify-between"><span className="text-slate-500">Platform Fee (15%)</span><span className="font-bold text-rose-500">SLE {(activeBooking.fare_amount * 0.15).toFixed(2)}</span></div>
                        <div className="mt-3 pt-3 border-t text-xs text-slate-400">Funds will be transferred directly to the driver's Monime wallet upon completion.</div>
                      </div>
                    )}
                    {activeBooking.status === 'in_progress' && activeBooking.payment_method === 'cash' && <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{activeBooking.cashPayment?.driverCashConfirmed ? 'The assigned driver has confirmed cash received.' : 'Waiting for the assigned driver to confirm receipt.'} {activeBooking.cashPayment?.riderCashConfirmed ? 'Your handover is recorded.' : 'Confirm only after handing over the physical cash.'} MatMove's fee capture is verified only after both confirmations.</p>}
                    {activeBooking.status === 'in_progress' && (
                      activeBooking.payment_method === 'cash' ? <button type="button" onClick={handleCashRideConfirmation} disabled={isRequesting || activeBooking.cashPayment?.riderCashConfirmed} className="w-full rounded-xl bg-emerald-700 py-4 font-bold text-white disabled:opacity-50">{isRequesting?'Confirming…':activeBooking.cashPayment?.riderCashConfirmed?'Cash handover confirmed':'Confirm Cash Handed to Driver'}</button> : <button onClick={handleOpenPaymentModal} disabled={isRequesting} className="w-full rounded-xl bg-emerald-600 py-4 font-bold text-white disabled:opacity-50 flex items-center justify-center gap-2">
                        {isRequesting ? 'Confirming…' : <><Banknote size={20}/> Confirm Arrival & Release Payment</>}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <h4 className="text-lg font-bold">{activeBooking.status === 'pending_admin' ? 'Request sent to Dispatch' : 'Finding a driver'}</h4>
                    <button onClick={cancelTrip} disabled={isRequesting} className="mt-4 text-sm font-bold text-red-600">Cancel Request</button>
                  </>
                )}
                {['pending', 'pending_admin'].includes(activeBooking.status) && ['ride', 'delivery'].includes(activeBooking.service_type) && (
                  <div className="mt-4 text-left"><FareNegotiation key={`${profile.id}:${activeBooking.id}`} userId={profile.id} bookingId={activeBooking.id} role="merchant" onFareChange={applyFareSnapshot} /></div>
                )}
              </div>
            )}
          </div>

        </div>
      )}

      {(activeSection === 'home' || activeSection === 'ride') && (
        activeBooking && ['accepted','in_progress'].includes(activeBooking.status)
          ? <ActiveTripMap key={activeBooking.id} userId={profile.id} bookingId={activeBooking.id} vehicleType={activeBooking.matmove_confirmed_vehicle_type || activeBooking.driver?.vehicle_type || activeBooking.vehicle_type}/>
          : <RideLocationPicker
              layout="map-first"
              key={profile.id}
              userId={profile.id}
              vehicleType={vehicleType}
              onBack={onBack || (() => {
                setRouteEditing(true);
                setPickup('');
                setDestination('');
                setPickupCoords(null);
                setDestinationCoords(null);
                setTripDistanceKm(null);
                setOfferAmount('');
              })}
              onBackToSelection={() => setRouteEditing(false)}
              bookingReady={Boolean(pickupCoords && destinationCoords && !routeEditing)}
              onRouteEditingChange={setRouteEditing}
              onChange={(selection: TripLocations) => {
                setPickup(selection.pickup?.address || '');
                setDestination(selection.destination?.address || '');
                setPickupCoords(selection.pickup?.coords || null);
                setDestinationCoords(selection.destination?.coords || null);
                setTripDistanceKm(selection.distanceKm);
                if (selection.distanceKm !== null) {
                  setOfferAmount(Math.max(
                    pricingRates[vehicleType]?.min || 15,
                    Math.ceil(((pricingRates[vehicleType]?.min || 15) + selection.distanceKm * (pricingRates[vehicleType]?.perKm || 3)) / 5) * 5
                  ).toString());
                } else {
                  setOfferAmount('');
                }
              }}
            />
      )}

      {activeSection === 'wallet' && (
        cashReviewOpen ? (
          <CashPaymentReview userId={profile.id} role="merchant" onBack={() => setCashReviewOpen(false)} />
        ) : (
          <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
            <h2 className="text-2xl font-bold">My Wallets</h2>
            <button type="button" onClick={() => setCashReviewOpen(true)} className="flex min-h-[76px] w-full items-center gap-3 rounded-2xl border border-amber-200 bg-white p-4 text-left shadow-sm transition hover:bg-amber-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-800"><Banknote size={21}/></span>
              <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold text-slate-950">Cash payment review</strong><small className="mt-1 block text-xs text-slate-500">{hasCashReviewCases ? 'You have a cash-payment case that needs attention.' : 'Review the status of any cash-payment case.'}</small></span>
              <span className={hasCashReviewCases ? "shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-extrabold text-amber-900" : "shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800"}>{hasCashReviewCases ? 'Review needed' : 'All clear'}</span>
              <ArrowRight size={17} className="shrink-0 text-slate-400"/>
            </button>
            {walletCards}
            <div className="mm-wallet-access-notice" role="status">
              { !canTransact && <p className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{isFrozen ? 'Your wallet is frozen. Contact support.' : 'Approval pending. Complete verification in Account & Profile; wallet features unlock after administrator approval.'}</p> }
            </div>
            <div id="mm-wallet-transactions" ref={walletTransactionsRef} className="mm-wallet-transaction-anchor">
              <TransactionHistory transactions={transactions} onSelect={setSelectedTx} />
            </div>
          </div>
        )
      )}

      {paymentModalData && (
        <div className="m-4 flex justify-center rounded-2xl border bg-slate-100 p-4">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl relative">
            <button onClick={() => setPaymentModalData(null)} className="absolute right-4 top-4 p-2 text-slate-400 hover:text-slate-600 rounded-full bg-slate-50"><X size={20} /></button>
            <h2 className="text-2xl font-bold mb-1">Confirm Completion</h2>
            <p className="text-sm text-slate-500 mb-6">Review transfer details below.</p>

            <div className="space-y-4 text-sm mb-8 bg-slate-50 p-5 rounded-2xl border border-slate-100 shadow-inner">
              <p className="flex justify-between items-center"><span className="text-slate-500">Driver</span> <b className="text-slate-900">{paymentModalData.driverName}</b></p>
              <div className="flex flex-col gap-1">
                <span className="text-slate-500">Driver Account ID</span>
                <b className="text-[11px] bg-slate-200 px-2 py-1.5 rounded font-mono text-slate-700 break-all">{paymentModalData.driverAccountId}</b>
              </div>
              <div className="border-t border-slate-200 pt-3 mt-1 space-y-2">
                <p className="flex justify-between items-center"><span className="text-slate-500">Driver Cut (85%)</span> <b className="text-emerald-600">SLE {Number(paymentModalData.driverEarnings).toFixed(2)}</b></p>
                <p className="flex justify-between items-center"><span className="text-slate-500">Platform Fee (15%)</span> <b className="text-rose-500">SLE {Number(paymentModalData.platformFee).toFixed(2)}</b></p>
              </div>
              <p className="flex justify-between items-center text-lg border-t border-slate-200 pt-3 mt-1"><span className="text-slate-800 font-bold">Total Payment</span> <b className="text-slate-900 font-black">SLE {paymentModalData.amount}</b></p>
            </div>

            <button onClick={executeRidePayment} disabled={isRequesting} className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 transition font-bold rounded-xl text-white flex justify-center items-center gap-2 shadow-md">
              {isRequesting ? 'Transferring…' : <><ShieldCheck size={20}/> Confirm & Transfer</>}
            </button>
          </div>
        </div>
      )}

      {selectedTx && <TransactionModal tx={selectedTx} onClose={() => setSelectedTx(null)} />}
      {isLoadModalOpen && <WalletTopUp userId={profile.id} allowed={canTransact && hasSleAccount} onClose={() => setIsLoadModalOpen(false)} onPaid={fetchLiveBalance} />}

      {isPayoutModalOpen && (
        <PayoutPanel userId={profile.id} allowed={canTransact && hasSleAccount}
          onClose={() => setIsPayoutModalOpen(false)} onBalanceChange={fetchLiveBalance} />
      )}

      {isGetPaidOpen && <ReceiveMoneyPanel sleWallet={sleWallet} onClose={() => setIsGetPaidOpen(false)} />}

      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/60 p-2 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="mm-merchant-transfer-title" className="relative max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-6">
            <button onClick={closeModals} disabled={isProcessingTransfer} className="absolute right-4 top-4 p-2 text-slate-400"><X size={20} /></button>
            <h2 id="mm-merchant-transfer-title" className="text-2xl font-bold mb-1">Account Transfer</h2>
            <label className="my-4 block text-sm font-bold">Send from<select value={transferCurrency} disabled={isProcessingTransfer || transferConfirmOpen} onChange={e => { setTransferCurrency(e.target.value as 'SLE' | 'USD'); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false); setTransferError(''); setTransferNotice(''); }} className="mt-2 block w-full rounded-xl border p-3"><option value="SLE">SLE wallet → SLE account</option><option value="USD">USD wallet → USD account</option></select></label>
            {transferError && <p role="alert" className="mb-3 text-sm text-red-700">{transferError}</p>}
            {transferNotice && <p role="status" className="mb-3 text-sm text-blue-700">{transferNotice}</p>}
            <p className="mb-4 text-sm text-slate-500">Verify the recipient by phone number, MatMove wallet ID or a selected phone contact.</p>
            <div className="mb-6 space-y-4">
              <input type="number" min="0.01" step="0.01" disabled={isProcessingTransfer || transferConfirmOpen} placeholder={`Amount (${transferCurrency})`} value={transferAmount} onChange={e => setTransferAmount(e.target.value)} className="w-full rounded-xl border p-4 text-xl font-bold" />
              <TransferRecipientPicker key={transferCurrency} currency={transferCurrency} disabled={isProcessingTransfer || transferConfirmOpen} online={true} onVerified={recipient => { setTransferRecipient(recipient?.accountId || ''); setTransferRecipientDetails(recipient); }} />
            </div>
            <button onClick={() => setTransferConfirmOpen(true)} disabled={!canTransact || isProcessingTransfer || transferConfirmOpen || !transferAmount || Number(transferAmount) <= 0 || !transferRecipientDetails?.verified} className="flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 p-4 font-bold text-white disabled:opacity-50">
              <Users size={20}/> Review transfer
            </button>
            {transferConfirmOpen && transferRecipientDetails && (
              <section aria-label="Confirm transfer" className="mt-4 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <h3 className="text-base font-extrabold text-emerald-950">Confirm this transfer</h3>
                <p className="text-sm text-emerald-900">You are sending <strong>{transferCurrency} {Number(transferAmount).toFixed(2)}</strong> to <strong>{transferRecipientDetails.name}</strong>.</p>
                <p className="text-xs text-emerald-900">Phone: {transferRecipientDetails.maskedPhone}</p>
                <p className="break-all text-xs text-emerald-900">Recipient wallet ID: {transferRecipientDetails.accountId}</p>
                <p className="text-xs text-emerald-900">Currency must match exactly. No exchange or automatic conversion will occur.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={isProcessingTransfer} onClick={() => setTransferConfirmOpen(false)} className="min-h-11 rounded-xl border border-emerald-300 bg-white px-3 text-sm font-bold text-emerald-900">Go back</button>
                  <button type="button" disabled={isProcessingTransfer} onClick={() => void executeTransfer()} className="min-h-11 rounded-xl bg-emerald-800 px-3 text-sm font-bold text-white">{isProcessingTransfer ? 'Sending…' : 'Confirm & Transfer'}</button>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {showPolicy && <PolicyModal onAccept={handleAcceptPolicy} />}
    </div>
  );
}

function nextMerchantOrderDateBoundary(value: string): string {
  // Africa/Freetown is UTC+0; make an inclusive date selection an exclusive next-day SQL bound.
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime())) return '';
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString();
}

function MerchantInventory({ profile }: any) {
  const [activeTab, setActiveTab] = useState<'products' | 'orders' | 'storefront'>('products');
  const [products, setProducts] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [ordersTotal,setOrdersTotal]=useState(0);
  const [ordersHasMore,setOrdersHasMore]=useState(false);
  const [orderFilter, setOrderFilter] = useState<'all' | 'pending' | 'completed' | 'cancelled'>('all');
  const [showAllOrders,setShowAllOrders]=useState(false);
  useEffect(()=>{
    if(!showAllOrders)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.body.style.overflow=previous;};
  },[showAllOrders]);
  const [orderDateFrom,setOrderDateFrom]=useState('');
  const [orderDateTo,setOrderDateTo]=useState('');
  const [orderSearchDraft,setOrderSearchDraft]=useState('');
  const [orderSearch,setOrderSearch]=useState('');
  const [error, setError] = useState('');
  const [updatingOrder, setUpdatingOrder] = useState<string | null>(null);

  const [productsLoading, setProductsLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [productsError, setProductsError] = useState('');
  const [ordersError, setOrdersError] = useState('');
  const productsGeneration = useRef(0), ordersGeneration = useRef(0);
  const ordersTotalRef=useRef(0);
  const refreshOrdersRef=useRef<()=>void>(()=>{});
  const fetchProducts = useCallback(async () => {
    const generation = ++productsGeneration.current;
    setProductsLoading(true); setProductsError('');
    try {
      const { data, error: queryError } = await supabase.from('products').select('*').eq('merchant_id', profile.id).is('deleted_at',null).order('created_at', { ascending: false });
      if (queryError) throw queryError;
      if (!Array.isArray(data)) throw new Error('Invalid product response.');
      if (generation === productsGeneration.current) setProducts(data);
    } catch { if (generation === productsGeneration.current) setProductsError('Could not load your catalog. Please retry.'); }
    finally { if (generation === productsGeneration.current) setProductsLoading(false); }
  }, [profile.id]);
  const fetchOrders = useCallback(async () => {
    const generation = ++ordersGeneration.current;
    setOrdersLoading(true); setOrdersError('');
    try {
      let query=supabase.from('app_orders')
        .select('*, rider:profiles!app_orders_rider_id_fkey(full_name, phone)',{count:'exact'})
        .eq('merchant_id',profile.id);
      if(orderFilter!=='all')query=query.eq('status',orderFilter);
      const {data,count,error:queryError}=await query
        .order('created_at',{ascending:false})
        .order('id',{ascending:false})
        .range(0,4);
      if(queryError)throw queryError;
      if(!Array.isArray(data)||typeof count!=='number')throw new Error('Your order count could not be confirmed.');
      if(data.some(order=>order.merchant_id!==profile.id))throw new Error('Order ownership could not be verified.');
      if(generation===ordersGeneration.current){
        setOrders(data);setOrdersTotal(count);ordersTotalRef.current=count;
        setOrdersHasMore(count>data.length);
      }
    } catch(error) {
      if(generation===ordersGeneration.current)setOrdersError(error instanceof Error?error.message:'Could not load your orders. Please retry.');
    } finally { if(generation===ordersGeneration.current)setOrdersLoading(false); }
  }, [profile.id,orderFilter]);

  const fetchOrdersPage = useCallback(async(offset=0,append=false)=>{
    const generation=++ordersGeneration.current;
    setOrdersLoading(true);setOrdersError('');
    try {
      if(orderDateFrom&&orderDateTo&&orderDateFrom>orderDateTo)throw new Error('Choose a valid order date range.');
      let query=supabase.from('app_orders')
        .select('*, rider:profiles!app_orders_rider_id_fkey(full_name, phone)',{count:'exact'})
        .eq('merchant_id',profile.id);
      if(orderFilter!=='all')query=query.eq('status',orderFilter);
      if(orderDateFrom)query=query.gte('created_at',`${orderDateFrom}T00:00:00.000Z`);
      if(orderDateTo){
        const exclusiveEnd=nextMerchantOrderDateBoundary(orderDateTo);
        if(!exclusiveEnd)throw new Error('Choose a valid order end date.');
        query=query.lt('created_at',exclusiveEnd);
      }
      if(orderSearch.trim())query=query.ilike('product_name',`%${orderSearch.trim()}%`);
      const {data,count,error:queryError}=await query
        .order('created_at',{ascending:false})
        .order('id',{ascending:false})
        .range(offset,offset+49);
      if(queryError)throw queryError;
      if(!Array.isArray(data)||typeof count!=='number'||!Number.isInteger(count))throw new Error('The complete order count could not be confirmed.');
      if(append&&offset>0&&ordersTotalRef.current!==0&&count!==ordersTotalRef.current)throw new Error('New order activity was detected while loading. Refresh the full order list before continuing.');
      if(data.length>50||(data.length===0&&offset<count))throw new Error('The order history returned an incomplete page. Retry before continuing.');
      if(data.some(order=>order.merchant_id!==profile.id||orderFilter!=='all'&&order.status!==orderFilter))throw new Error('Order ownership or status could not be verified.');
      if(generation===ordersGeneration.current){
        setOrders(previous=>{
          if(!append)return data;
          const seen=new Set(previous.map(order=>order.id));
          return [...previous,...data.filter(order=>!seen.has(order.id))];
        });
        setOrdersTotal(count);ordersTotalRef.current=count;
        setOrdersHasMore(offset+data.length<count);
      }
    }catch(error){
      if(generation===ordersGeneration.current)setOrdersError(error instanceof Error?error.message:'Could not load your complete order history.');
    }finally{if(generation===ordersGeneration.current)setOrdersLoading(false);}
  },[profile.id,orderFilter,orderDateFrom,orderDateTo,orderSearch]);

  const refreshOrders=useCallback(()=>{
    if(showAllOrders)void fetchOrdersPage(0,false);
    else void fetchOrders();
  },[showAllOrders,fetchOrders,fetchOrdersPage]);
  refreshOrdersRef.current=refreshOrders;

  useEffect(() => {
    setProducts([]); setOrders([]); setOrdersTotal(0); setOrdersHasMore(false);
    void fetchProducts(); refreshOrdersRef.current();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refreshOrdersRef.current(); }, 15000);
    const channel = supabase.channel(`merchant-orders-${profile.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'app_orders', filter: `merchant_id=eq.${profile.id}` }, () => refreshOrdersRef.current()).subscribe();
    return () => { productsGeneration.current++; ordersGeneration.current++; window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [profile.id, fetchProducts]);

  useEffect(()=>{
    if(showAllOrders)void fetchOrdersPage(0,false);
    else void fetchOrders();
    return()=>{ordersGeneration.current++;};
  },[showAllOrders,fetchOrders,fetchOrdersPage]);

  const handleUpdateOrderStatus = async (orderId: string, status: string) => {
    if (updatingOrder) return;
    setUpdatingOrder(orderId); setError('');
    try {
      const { error: updateError } = await supabase.from('app_orders').update({ status }).eq('id', orderId).eq('merchant_id', profile.id);
      if (updateError) throw updateError;
      if(showAllOrders)await fetchOrdersPage(0,false);else await fetchOrders();
    } catch (err: any) { setError(err.message || 'Unable to update this order.'); } finally { setUpdatingOrder(null); }
  };

  const handleWhatsAppCustomer = (order: any) => {
    let digits = String(order.customer_phone || order.rider?.phone || '').replace(/\D/g, '');
    if (digits.startsWith('0') && digits.length === 9) { digits = `232${digits.slice(1)}`; }
    if (!/^[1-9]\d{6,14}$/.test(digits)) { setError('This order does not have a valid customer phone number.'); return; }
    const message = encodeURIComponent(`Hello ${order.rider?.full_name || 'there'}, regarding your MatMove order for ${order.product_name}.`);
    window.open(`https://wa.me/${digits}?text=${message}`, '_blank', 'noopener,noreferrer');
  };

  const displayedOrders=showAllOrders?orders:orders.slice(0,5);

  const merchantOrdersWorkspace = (
    <div className={showAllOrders ? "mm-merchant-workspace mm-history-fullscreen fixed inset-0 z-[10000] overflow-y-auto bg-[#f1f6f4] p-4 pb-[calc(24px+env(safe-area-inset-bottom))] sm:p-6" : "mm-merchant-workspace mx-auto max-w-5xl space-y-6 p-4 sm:p-6"}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <h1 className="text-3xl font-bold">Inventory & Orders</h1>
        <div className="flex rounded-xl bg-slate-100 p-1">
          <button onClick={() => setActiveTab('products')} className={`rounded-lg px-4 py-2 text-sm font-bold ${activeTab === 'products' ? 'bg-white shadow-sm' : ''}`}>My Catalog</button>
          <button onClick={() => setActiveTab('orders')} className={`rounded-lg px-4 py-2 text-sm font-bold ${activeTab === 'orders' ? 'bg-white shadow-sm' : ''}`}>In-App Orders</button>
          <button onClick={() => setActiveTab('storefront')} className={`rounded-lg px-4 py-2 text-sm font-bold ${activeTab === 'storefront' ? 'bg-white shadow-sm' : ''}`}>My Storefront</button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
      {activeTab === 'products' ? (
        <MerchantProductCatalog key={profile.id} userId={profile.id} products={products} loading={productsLoading} loadError={productsError} onReload={fetchProducts}/>
      ) : activeTab === 'storefront' ? (
        <MerchantStorefrontSettings profile={profile}/>
      ) :(
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-base font-extrabold text-slate-900">{showAllOrders?'All in-app orders':'Recent in-app orders'}</h2><p className="mt-1 text-xs text-slate-500">{showAllOrders?'Filter all your orders by status, date and product.':'Latest five customer orders.'}</p></div>
            <div className="flex items-center gap-2">{showAllOrders&&<button type="button" onClick={()=>{setShowAllOrders(false);setOrderDateFrom('');setOrderDateTo('');setOrderSearch('');setOrderSearchDraft('');}} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold">Back</button>}{!showAllOrders&&ordersTotal>0&&<button type="button" onClick={()=>setShowAllOrders(true)} className="min-h-10 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800">View All</button>}<button type="button" onClick={() => void refreshOrders()} className="min-h-10 rounded-xl border bg-white px-3 py-2 text-sm font-semibold">Refresh</button></div>
          </div>
          <div className="flex rounded-lg bg-slate-100 p-1">{(['all', 'pending', 'completed', 'cancelled'] as const).map(filter => <button key={filter} onClick={() => setOrderFilter(filter)} className={`rounded-md px-3 py-2 text-sm font-bold capitalize ${orderFilter === filter ? 'bg-white shadow-sm' : ''}`}>{filter}</button>)}</div>
          {showAllOrders&&<HistoryDateFilter fromDate={orderDateFrom} toDate={orderDateTo} onFromDateChange={setOrderDateFrom} onToDateChange={setOrderDateTo} filteredCount={orders.length} totalCount={ordersTotal} noun="orders"/>}
          {showAllOrders&&<form onSubmit={event=>{event.preventDefault();setOrderSearch(orderSearchDraft.trim());}} className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2"><input type="search" aria-label="Search in-app orders" value={orderSearchDraft} onChange={event=>setOrderSearchDraft(event.target.value)} placeholder="Search product name…" className="min-h-10 min-w-[180px] flex-1 rounded-lg border border-slate-200 px-3 text-sm"/><button type="submit" className="min-h-10 rounded-lg bg-slate-900 px-4 text-xs font-bold text-white">Search</button></form>}
          {ordersLoading && !orders.length ? null : ordersError ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{ordersError}<button type="button" className="ml-2 min-h-11 px-2 font-bold underline" onClick={() => void fetchOrders()}>Retry orders</button></p> : !displayedOrders.length ? <p className="rounded-2xl border bg-white py-10 text-center text-slate-500">No orders found.</p> : null}
          <div className="mm-motion-list space-y-3">{displayedOrders.map(order => (
            <article key={order.id} className="flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 sm:flex-row">
              <div>
                <h3 className="text-lg font-bold">{order.product_name}</h3>
                <p className={`mt-2 text-sm font-bold ${order.wallet_payment_status === 'paid' ? 'text-emerald-700' : 'text-amber-700'}`}>{order.wallet_payment_status === 'paid' ? 'Paid in-app — merchant wallet credited' : 'Payment not confirmed'}</p>
                {order.wallet_payment_id && <p className="mt-1 break-all text-xs text-slate-500">Payment receipt: {order.wallet_payment_id}</p>}
                <p className="mt-1 text-xs font-bold text-slate-500">Quantity: {order.quantity || 1} · {order.status}</p>
                <div className="mt-3 space-y-2 text-sm text-slate-600">
                  <p className="flex items-center gap-2"><User size={14} />{order.rider?.full_name || 'Customer'}</p>
                  <p className="flex items-center gap-2"><Phone size={14} />{order.customer_phone || order.rider?.phone || 'No phone provided'}</p>
                  <p className="flex items-center gap-2"><MapPin size={14} />{order.delivery_location || 'No location provided'}</p>
                  {order.delivery_time && <p className="flex items-center gap-2"><CalendarClock size={14} />{new Date(order.delivery_time).toLocaleString()}</p>}
                </div>
                <p className="mt-3 text-xs text-slate-400">{new Date(order.created_at).toLocaleString()}</p>
              </div>
              <div className="sm:text-right">
                <p className="text-xl font-bold text-orange-600">{catalogMoney(order.price,'SLE')}</p>
                <div className="mt-3 flex flex-wrap gap-2 sm:justify-end">
                  <button onClick={() => handleWhatsAppCustomer(order)} className="flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700"><MessageCircle size={14} /> WhatsApp Customer</button>
                  <button disabled={updatingOrder !== null || order.status !== 'pending'} onClick={() => void handleUpdateOrderStatus(order.id, 'completed')} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{updatingOrder === order.id ? 'Saving…' : order.status === 'pending' ? 'Mark Completed' : order.status === 'completed' ? 'Delivered' : order.status === 'cancelled' ? 'Cancelled' : 'Finalized'}</button>
                </div>
              </div>
            </article>
          ))}</div>
          {showAllOrders&&ordersHasMore&&<button type="button" disabled={ordersLoading} onClick={()=>void fetchOrdersPage(orders.length,true)} className="flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50">Load 50 more orders</button>}
          {showAllOrders&&!ordersHasMore&&orders.length>0&&!ordersLoading&&<p className="text-center text-xs text-slate-500">All {orders.length.toLocaleString()} of {ordersTotal.toLocaleString()} matching orders have been loaded.</p>}
        </div>
      )}
    </div>
  );
  return showAllOrders ? createPortal(merchantOrdersWorkspace,document.body) : merchantOrdersWorkspace;
}

function MerchantTrips({ profile, onResume }: any) {
  return <TripHistory userId={profile.id} role="merchant" accountLabel={profile.full_name || 'Merchant'} accountEmail={profile.email} onResume={onResume} />;
}

function PolicyModal({ onAccept }: { onAccept: () => void }) {
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="shrink-0 bg-slate-900 p-6 text-white"><h2 className="text-xl font-bold">MatMove Safety & Compliance Policy</h2><p className="mt-1 text-xs text-slate-400">Sierra Leone Road Safety Authority (SLRSA) Guidelines</p></div>
        <div className="flex-1 space-y-4 overflow-y-auto p-6 text-sm text-slate-600">
          <p><strong>1. Compliance with SLRSA:</strong> All users must adhere to the traffic rules and regulations set forth by the Sierra Leone Road Safety Authority.</p>
          <p><strong>2. Liability & Accidents:</strong> MatMove Enterprise acts as a technology platform connecting users. Its published terms govern responsibilities relating to accidents, injuries, property loss and damage during transit.</p>
          <p><strong>3. Vehicle Safety:</strong> Drivers must ensure their vehicles are roadworthy, insured and licensed.</p>
          <p><strong>4. Account Suspension:</strong> Safety violations or reports of reckless behaviour may result in wallet freezing and account suspension.</p>
          <p className="border-t pt-3 font-bold text-slate-900">By clicking “I Accept”, you acknowledge that you have read and agree to this policy.</p>
        </div>
        <div className="shrink-0 border-t bg-slate-50 p-4"><button onClick={onAccept} className="w-full rounded-xl bg-indigo-600 py-4 font-bold text-white">I Accept & Agree</button></div>
      </div>
    </div>
  );
}


type MerchantStorefrontRecord = {
  merchant_id: string;
  slug: string;
  display_name: string;
  description: string;
  location_label: string;
  whatsapp_number: string | null;
  is_published: boolean;
  latitude: number | null;
  longitude: number | null;
  delivery_enabled: boolean;
  delivery_radius_km: number | string;
};

function storefrontSlug(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
}

function MerchantStorefrontSettings({ profile }: { profile: any }) {
  const suggestedName = String(profile?.business_name || profile?.full_name || 'My business').trim();
  const [store, setStore] = useState<MerchantStorefrontRecord | null>(null);
  const [displayName, setDisplayName] = useState(suggestedName);
  const [slug, setSlug] = useState(() => storefrontSlug(suggestedName) || `matmove-${String(profile?.id || '').slice(0, 8)}`);
  const [description, setDescription] = useState('');
  const [locationLabel, setLocationLabel] = useState(String(profile?.city || ''));
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [isPublished, setIsPublished] = useState(false);
  const [deliveryEnabled, setDeliveryEnabled] = useState(false);
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState('5');
  const [storeLatitude, setStoreLatitude] = useState('');
  const [storeLongitude, setStoreLongitude] = useState('');
  const [capturingStoreLocation, setCapturingStoreLocation] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const session = await supabase.auth.getSession();
        if (session.error || session.data.session?.user.id !== profile.id) {
          throw new Error('Your sign-in changed. Reopen Business and try again.');
        }
        const result = await supabase.from('merchant_storefronts')
          .select('merchant_id,slug,display_name,description,location_label,whatsapp_number,is_published,latitude,longitude,delivery_enabled,delivery_radius_km')
          .eq('merchant_id', profile.id).maybeSingle();
        if (result.error) throw result.error;
        if (!live) return;
        if (result.data) {
          const row = result.data as MerchantStorefrontRecord;
          if (row.merchant_id !== profile.id) throw new Error('The storefront owner could not be verified.');
          setStore(row);
          setDisplayName(row.display_name);
          setSlug(row.slug);
          setDescription(row.description || '');
          setLocationLabel(row.location_label || '');
          setWhatsappNumber(row.whatsapp_number || '');
          setIsPublished(row.is_published === true);
          setDeliveryEnabled(row.delivery_enabled === true);
          setDeliveryRadiusKm(String(row.delivery_radius_km ?? 5));
          setStoreLatitude(row.latitude == null ? '' : String(row.latitude));
          setStoreLongitude(row.longitude == null ? '' : String(row.longitude));
        }
      } catch (loadError: any) {
        if (live) setError(loadError?.message || 'Your storefront settings could not be loaded.');
      } finally {
        if (live) setLoading(false);
      }
    };
    void load();
    return () => { live = false; };
  }, [profile.id]);

  const publicUrl = typeof window !== 'undefined' && store?.is_published ? `${window.location.origin}/shop/${store.slug}` : '';

  const captureBusinessLocation = () => {
    if (!navigator.geolocation) {
      setError('This browser does not provide location access. Enter the business coordinates manually.');
      return;
    }
    setCapturingStoreLocation(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      position => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
          || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
          setError('The device returned an invalid business location.');
        } else {
          setStoreLatitude(latitude.toFixed(6));
          setStoreLongitude(longitude.toFixed(6));
          setNotice('Business location captured. Confirm you are at your business premises before saving.');
        }
        setCapturingStoreLocation(false);
      },
      () => {
        setError('Could not access this device location. Enter the business coordinates manually or try again on-site.');
        setCapturingStoreLocation(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || loading) return;
    const name = displayName.trim();
    const nextSlug = slug.trim().toLowerCase();
    const summary = description.trim();
    const location = locationLabel.trim();
    const phone = whatsappNumber.trim();
    if (name.length < 2 || name.length > 100) return setError('Business name must be between 2 and 100 characters.');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(nextSlug) || nextSlug.length < 3 || nextSlug.length > 48) return setError('Use a URL name between 3 and 48 characters, with lowercase letters, numbers and single hyphens.');
    if (summary.length > 600 || (isPublished && summary.length < 10)) return setError(isPublished ? 'Add a short business description before publishing.' : 'Description must be 600 characters or fewer.');
    if (location.length > 120) return setError('Location must be 120 characters or fewer.');
    if (phone && !/^\+[1-9][0-9]{6,14}$/.test(phone)) return setError('Enter WhatsApp with the country code, for example +232XXXXXXXX.');
    const hasLatitude = storeLatitude.trim().length > 0;
    const hasLongitude = storeLongitude.trim().length > 0;
    const latitude = hasLatitude ? Number(storeLatitude) : null;
    const longitude = hasLongitude ? Number(storeLongitude) : null;
    if (hasLatitude !== hasLongitude
      || (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90))
      || (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
      return setError('Enter valid business latitude and longitude together.');
    }
    const radius = Number(deliveryRadiusKm);
    if (!Number.isFinite(radius) || radius < 0.5 || radius > 50) {
      return setError('Delivery distance must be between 0.5 km and 50 km.');
    }
    if (deliveryEnabled && (latitude === null || longitude === null)) {
      return setError('Set your business location before enabling delivery.');
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const session = await supabase.auth.getSession();
      const authSession = session.data.session;
      if (session.error || !authSession || authSession.user.id !== profile.id || !authSession.access_token) {
        throw new Error('Your sign-in changed. Reopen Business and try again.');
      }
      const payload = {
        merchant_id: profile.id,
        slug: nextSlug,
        display_name: name,
        description: summary,
        location_label: location,
        whatsapp_number: phone || null,
        is_published: isPublished,
        latitude,
        longitude,
        delivery_enabled: deliveryEnabled,
        delivery_radius_km: radius,
        updated_at: new Date().toISOString(),
      };
      const result = await supabase.from('merchant_storefronts')
        .upsert(payload, { onConflict: 'merchant_id' })
        .select('merchant_id,slug,display_name,description,location_label,whatsapp_number,is_published,latitude,longitude,delivery_enabled,delivery_radius_km')
        .single();
      if (result.error) {
        if (result.error.code === '23505') throw new Error('That storefront URL is already in use. Choose another one.');
        throw result.error;
      }
      if (!result.data || result.data.merchant_id !== profile.id || result.data.slug !== nextSlug) {
        throw new Error('The storefront save could not be verified. Refresh and check your settings.');
      }
      setStore(result.data as MerchantStorefrontRecord);
      setNotice(isPublished ? 'Your storefront is now published.' : 'Your storefront settings are saved as a draft.');
    } catch (saveError: any) {
      setError(saveError?.message || 'Your storefront could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async () => {
    if (!store?.is_published || !publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Copy was not available in this browser. Copy the storefront address from the field above.');
    }
  };

  return (
    <section aria-label="Merchant storefront settings" className="mx-auto max-w-3xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-3xl border border-emerald-100 bg-gradient-to-r from-emerald-50 via-white to-sky-50 p-5">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-800">MatMove marketplace</p>
          <h2 className="mt-1 text-xl font-black text-slate-950">Your public storefront</h2>
          <p className="mt-1 max-w-xl text-sm leading-5 text-slate-600">Create a public page for your business and share its products with customers.</p>
        </div>
        <span className={store?.is_published ? 'rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-extrabold text-emerald-900' : 'rounded-full bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-700'}>
          {store?.is_published ? 'Published' : 'Draft'}
        </span>
      </header>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {loading ? (
        <div className="rounded-2xl bg-white p-6 text-sm text-slate-500">Loading storefront settings…</div>
      ) : (
        <form onSubmit={save} className="space-y-4 rounded-3xl border border-white bg-white p-4 shadow-[0_12px_36px_rgba(16,85,70,.07)] sm:p-6">
          <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
            Public business name
            <input required maxLength={100} value={displayName} onChange={event => setDisplayName(event.target.value)} className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-950 outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-50"/>
          </label>
          <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
            Storefront web address
            <span className="block rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-xs font-semibold text-slate-500">matmove.space/shop/</span>
            <input required maxLength={48} value={slug} onChange={event => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-'))} placeholder="your-business-name" className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-50"/>
          </label>
          <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
            About your business
            <textarea maxLength={600} rows={4} value={description} onChange={event => setDescription(event.target.value)} placeholder="Tell customers what your business offers…" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-medium text-slate-950 outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-50"/>
            <span className="block text-right text-[11px] font-medium text-slate-500">{description.length}/600</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
              Public location
              <input maxLength={120} value={locationLabel} onChange={event => setLocationLabel(event.target.value)} placeholder="e.g. Freetown" className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-950 outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-50"/>
            </label>
            <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
              WhatsApp contact (optional)
              <input type="tel" maxLength={16} value={whatsappNumber} onChange={event => setWhatsappNumber(event.target.value.replace(/[^0-9+]/g, '').replace(/(?!^)[+]/g, ''))} placeholder="+232XXXXXXXX" className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-950 outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-50"/>
            </label>
          </div>
          <section aria-label="Delivery service area" className="space-y-3 rounded-2xl border border-sky-100 bg-sky-50/60 p-4">
            <div>
              <h3 className="text-sm font-black text-slate-950">Delivery service area</h3>
              <p className="mt-1 text-xs leading-5 text-slate-600">Choose whether your business delivers to customers. Your delivery area is measured from your business location in a straight line.</p>
            </div>
            <label className="flex min-h-12 items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm font-bold text-slate-900">
              <input type="checkbox" checked={deliveryEnabled} onChange={event => setDeliveryEnabled(event.target.checked)} className="h-5 w-5 accent-sky-700"/>
              I offer delivery from this business
            </label>
            {deliveryEnabled && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
                    Maximum delivery distance (km)
                    <input type="number" required min="0.5" max="50" step="0.5" value={deliveryRadiusKm} onChange={event => setDeliveryRadiusKm(event.target.value)} className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-50"/>
                  </label>
                  <div className="flex items-end">
                    <button type="button" onClick={captureBusinessLocation} disabled={capturingStoreLocation} className="min-h-12 w-full rounded-xl bg-sky-700 px-3 text-xs font-extrabold text-white disabled:opacity-60">
                      {capturingStoreLocation ? 'Getting business location…' : 'Use this device’s location'}
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
                    Business latitude
                    <input type="number" step="any" min="-90" max="90" value={storeLatitude} onChange={event => setStoreLatitude(event.target.value)} placeholder="Latitude" className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-50"/>
                  </label>
                  <label className="block space-y-1.5 text-xs font-extrabold text-slate-700">
                    Business longitude
                    <input type="number" step="any" min="-180" max="180" value={storeLongitude} onChange={event => setStoreLongitude(event.target.value)} placeholder="Longitude" className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-50"/>
                  </label>
                </div>
                <p className="text-[11px] leading-5 text-slate-500">Set this while at your business premises. Coordinates are public on a published storefront so MatMove can check whether a customer is inside your delivery radius. They are not your personal home location.</p>
              </>
            )}
          </section>
          <label className="flex min-h-14 items-center gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/70 px-4 py-3 text-sm font-bold text-emerald-950">
            <input type="checkbox" checked={isPublished} onChange={event => setIsPublished(event.target.checked)} className="h-5 w-5 accent-emerald-700"/>
            Publish this storefront so customers can view it
          </label>
          <p className="text-xs leading-5 text-slate-500">Draft storefronts are private. When published, customers can see your public business name, description, location, contact and available products. Your account, wallet and KYC information stay private.</p>
          <button type="submit" disabled={saving} className="min-h-12 w-full rounded-xl bg-gradient-to-r from-emerald-700 to-sky-700 px-5 text-sm font-extrabold text-white shadow-sm disabled:opacity-60">
            {saving ? 'Saving…' : isPublished ? 'Save & publish storefront' : 'Save storefront as draft'}
          </button>
        </form>
      )}
      {store?.is_published && (
        <section className="rounded-2xl border border-emerald-100 bg-white p-4">
          <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">Share your storefront</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input readOnly value={publicUrl} aria-label="Public storefront address" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"/>
            <button type="button" onClick={() => void copyLink()} className="min-h-11 rounded-xl bg-slate-900 px-4 text-xs font-extrabold text-white">{copied ? 'Copied' : 'Copy link'}</button>
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-xl border border-emerald-200 px-4 text-xs font-extrabold text-emerald-800">Open store</a>
          </div>
        </section>
      )}
    </section>
  );
}
