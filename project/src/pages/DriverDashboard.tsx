import ActiveTripMap from '@/components/ActiveTripMap';
import { getFreshDriverPosition } from '@/lib/driverLocation';
import VehicleArtwork, { resolveVehicleKind } from '@/components/VehicleArtwork';
import MapScrollCue from '@/components/MapScrollCue';
import { CashMonimeSuccess } from '@/components/CashMonimeSuccess';
import { SkeletonBlock, SkeletonList } from '@/components/Skeleton';

import FareNegotiation from '@/components/FareNegotiation';
import { readRideFares, type FareSnapshot } from '@/services/fareNegotiationService';
import { applyRideFare, assertDriverFare, mergeRideRow } from '@/lib/useRideNegotiation';
import { attachTripContacts } from '@/lib/tripContacts';
import { loadGoogleMaps } from '@/lib/googleMapsLoader';
import { createMatMoveGoogleMapOptions } from '@/lib/googleMapsOptions';


import WalletCardsView from '@/components/WalletCards';
import TransferRecipientPicker, { type VerifiedRecipient } from '@/components/TransferRecipientPicker';
import TransactionHistory from '@/components/TransactionHistory';

import TripHistory from '@/components/TripHistory';

import PayoutPanel from '@/components/PayoutPanel';
import ReceiveMoneyPanel from '@/components/ReceiveMoneyPanel';
import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { WalletTopUp } from '@/components/WalletTopUp';
import { TransactionModal } from '@/components/TransactionModal';
import { useWalletAccess } from '@/lib/useWalletAccess';
import { walletFetch } from '@/lib/apiFetch';
import { updateRide, readRidePayment, readCashRideStatus } from '@/services/rideService';
import {
  Car, MapPin, Navigation, Power, User, Phone,
  Loader2, X, Smartphone, ArrowUpRight, ArrowDownLeft,
  Users, RefreshCw, Plus, Wallet, Activity, Copy,
  Check, Share2
} from 'lucide-react';

export function DriverDashboard(props: any) {
  const radarSection = props.activeSection === 'trips' ? 'home' : props.activeSection;
  const workspaceVisible = props.isWorkspaceVisible !== false && props.activeSection !== 'trips';
  return <>
    <DriverMain key={props.profile.id} {...props} activeSection={radarSection} isWorkspaceVisible={workspaceVisible}/>
    {props.activeSection === 'trips' && <DriverTrips profile={props.profile} onResume={props.onResumeTrip}/>}
  </>;
}

function DriverMain({ profile, wallet, activeSection, resumeTripId, isWorkspaceVisible = true, onOpenRequests }: any) {
  const [sleWallet, setSleWallet] = useState<any>(wallet);
  const [rideNotice, setRideNotice] = useState('');
  const [cashSuccessOpen, setCashSuccessOpen] = useState(false);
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
  const walletTransactionsRef = useRef<HTMLDivElement>(null);

  const [isOnline, setIsOnline] = useState(false);
  const [checkingGps, setCheckingGps] = useState(false);
  const presenceBusy = useRef(false);
  const lastPresenceSent = useRef(0);
  const publishPresence = useCallback(async (action: 'online'|'heartbeat'|'offline', latitude?: number, longitude?: number, accuracy?: number, observedAt?: string) => {
    const { data, error } = await supabase.rpc('matmove_set_driver_presence', {
      p_action: action, p_latitude: latitude ?? null, p_longitude: longitude ?? null, p_accuracy_m: accuracy ?? null, p_observed_at: observedAt ?? null
    });
    if (error) throw new Error(error.message || 'Driver availability could not be confirmed.');
    return data;
  }, []);
  const toggleOnline = async () => {
    if (presenceBusy.current) return;
    presenceBusy.current = true;
    try {
      if (isOnline) {
        await publishPresence('offline');
        setIsOnline(false);
        setRideNotice('You are offline. New requests will no longer be sent to your driver radar.');
        return;
      }
      setCheckingGps(true);
      setRideNotice('Checking GPS accuracy. Keep MatMove open while we find a fresh location within 150 metres.');
      const position = await getFreshDriverPosition({
        timeoutMs: 30000,
        onProgress: accuracy => {
          setRideNotice(typeof accuracy === 'number'
            ? `Improving GPS accuracy: currently about ${Math.round(accuracy)} metres. MatMove needs 150 metres or better.`
            : 'Waiting for a fresh GPS fix. Keep MatMove open and allow location access.');
        },
      });
      const { latitude, longitude, accuracy } = position.coords;
      const result = await publishPresence('online', latitude, longitude, accuracy, new Date(position.timestamp).toISOString());
      if (!result?.online) throw new Error(result?.busy ? 'Finish your active trip before going online for new requests.' : 'MatMove could not confirm your online status.');
      lastPresenceSent.current = Date.now();
      setIsOnline(true);
      setRideNotice('');
    } catch (error: any) {
      setRideNotice(error?.code === 1 ? 'Location permission is required to go online. Enable location access and retry.' : error.message || 'Could not update your availability.');
    } finally {
      setCheckingGps(false);
      presenceBusy.current = false;
    }
  };
  useEffect(() => {
    let live = true;
    void supabase.rpc('matmove_driver_presence_snapshot').then(({ data, error }) => {
      if (live && !error && data?.online && data?.fresh) setIsOnline(true);
    });
    return () => { live = false; };
  }, [profile?.id]);
  useEffect(() => {
    if (!isOnline || !profile?.id) return;
    let live = true, sending = false;
    const send = (position: GeolocationPosition) => {
      if (!live || sending || Date.now() - lastPresenceSent.current < 10000) return;
      const { latitude, longitude, accuracy } = position.coords;
      if (!Number.isFinite(accuracy) || accuracy > 150 || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
      sending = true;
      void publishPresence('heartbeat', latitude, longitude, accuracy, new Date(position.timestamp).toISOString())
        .then(result => { if (live && result?.online) lastPresenceSent.current = Date.now(); else if (live) { setIsOnline(false); setRideNotice('You were taken offline because MatMove could not confirm driver eligibility.'); } })
        .catch(() => { if (live && Date.now() - lastPresenceSent.current > 45000) { setIsOnline(false); setRideNotice('Your driver heartbeat expired. Go online again when your connection and GPS are stable.'); } })
        .finally(() => { sending = false; });
    };
    if (!navigator.geolocation) { setIsOnline(false); setRideNotice('Location services are unavailable. You have been taken offline.'); return; }
    const watch = navigator.geolocation.watchPosition(send, () => {
      if (live && Date.now() - lastPresenceSent.current > 45000) { setIsOnline(false); setRideNotice('GPS heartbeat was lost. You have been taken offline.'); }
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || sending || Date.now() - lastPresenceSent.current < 10000) return;
      navigator.geolocation.getCurrentPosition(send, () => {
        if (live && Date.now() - lastPresenceSent.current > 45000) { setIsOnline(false); setRideNotice('GPS heartbeat expired. You have been taken offline.'); }
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
    }, 10000);
    return () => { live = false; navigator.geolocation.clearWatch(watch); window.clearInterval(heartbeat); };
  }, [isOnline, profile?.id, publishPresence]);
  const [activeRequests, setActiveRequests] = useState<any[]>([]);

  const [negotiatingId, setNegotiatingId] = useState<string | null>(null);
  const [fareSnapshots, setFareSnapshots] = useState<Record<string, FareSnapshot>>({});
  const tripMutex = useRef(false);
  const radarMutation = useRef(0);
  const currentDriver = useRef(profile.id);
  currentDriver.current = profile.id;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const applyDriverFare = (snapshot: FareSnapshot) => {
    if (!mounted.current || snapshot.viewerId !== currentDriver.current) return;
    setFareSnapshots(previous => {
      const old = previous[snapshot.bookingId];
      if (old && (snapshot.fareVersion < old.fareVersion || Date.parse(snapshot.serverTime) < Date.parse(old.serverTime))) return previous;
      return { ...previous, [snapshot.bookingId]: snapshot };
    });
    setActiveRequests(previous => previous.map(item => applyRideFare(item, snapshot, profile.id)));
  };
  const fareBlockReason = (booking: any) => {
    if(booking.driver_id&&booking.driver_id!==profile.id)return 'This request is assigned to another driver.';
    if(!Number.isFinite(Number(booking.fare_amount))||Number(booking.fare_amount)<=0)return 'Awaiting a confirmed fare. This request cannot be accepted or charged yet.';
    const snapshot = fareSnapshots[booking.id];
    if (!snapshot) return '';
    try { assertDriverFare(snapshot, booking, profile.id); return ''; }
    catch (error: any) { return error.message; }
  };
  const vehicleBlockReason = (booking: any) => {
    const normalize = (value: unknown) => {
      const type = String(value || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (/motorbike|motorcycle|okada|\bbike\b/.test(type)) return 'bike';
      if (/tricycle|\bkeke\b|\bkekeh\b/.test(type)) return 'keke';
      if (/van|truck|minibus/.test(type)) return 'van';
      if (/\bcar\b|sedan|saloon|suv/.test(type)) return 'car';
      return '';
    };
    const requested = normalize(booking.vehicle_type);
    const registered = normalize(profile?.vehicle_type);
    if (!requested) return 'This request has no recorded vehicle category and cannot be accepted.';
    if (!registered) return 'Your registered vehicle category is missing. Update your driver details before accepting.';
    if (requested !== registered) {
      const labels: Record<string,string> = { bike: 'motorbike (Okada)', keke: 'tricycle (Keke)', car: 'car', van: 'van / truck' };
      return `This request requires a ${labels[requested]} vehicle. Your registered vehicle is ${labels[registered]}.`;
    }
    return '';
  };
  const [requestsLoading, setRequestsLoading] = useState(false);
  const requestsLoadedOwner = useRef('');
  const [requestsError, setRequestsError] = useState('');
  const [requestsRetry, setRequestsRetry] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState('');
  const [mapRetry, setMapRetry] = useState(0);

  const mapContainer = useRef<HTMLDivElement>(null);
  const googleMap = useRef<google.maps.Map | null>(null);

  const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
  const [isPayoutModalOpen, setIsPayoutModalOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [networkProvider, setNetworkProvider] = useState<'orange' | 'afrimoney'>('orange');
  const [isProcessingPayout, setIsProcessingPayout] = useState(false);

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isGetPaidOpen, setIsGetPaidOpen] = useState(false);
  const [transferAmount, setTransferAmount] = useState('');
  const [transferCurrency, setTransferCurrency] = useState<'SLE' | 'USD'>('SLE');
  const [transferError, setTransferError] = useState('');
  const [transferNotice,setTransferNotice] = useState('');
  const [transferRecipient, setTransferRecipient] = useState('');
  const [transferRecipientDetails, setTransferRecipientDetails] = useState<VerifiedRecipient | null>(null);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [isProcessingTransfer, setIsProcessingTransfer] = useState(false);

  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [showPolicy, setShowPolicy] = useState(false);

  const { frozen: isFrozen, approved: isApproved } = useWalletAccess(profile.id);
  const canTransact = !isFrozen && isApproved;

  const monimeAccountId = sleWallet?.monime_account_id || sleWallet?.metadata?.monime_account_id || 'Pending Setup';

  useEffect(() => {
    if (profile?.id) {
      const accepted = localStorage.getItem(`matmove_policy_${profile.id}`);
      if (!accepted) setShowPolicy(true);
    }
  }, [profile?.id]);

  const handleAcceptPolicy = () => {
    localStorage.setItem(`matmove_policy_${profile.id}`, 'true');
    setShowPolicy(false);
  };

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
  }, [profile?.id, canTransact]);

  const walletSetupPanel = canTransact && !hasSleAccount ? <section role="status" className="m-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-950">
    <p className="font-bold">{isSettingUpWallet ? 'Setting up your SLE wallet…' : 'Finish wallet setup'}</p>
    <p className="mt-1 text-sm">Your dashboard is available. Loading becomes available when your wallet account is ready.</p>
    {walletSetupError && <p role="alert" className="mt-2 text-red-700">{walletSetupError}</p>}
    <button type="button" disabled={isSettingUpWallet} onClick={() => void setupSleWallet()} className="mt-3 rounded-xl bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50">{isSettingUpWallet ? 'Setting up…' : 'Retry wallet setup'}</button>
  </section> : null;

  useEffect(() => {
    void fetchLiveBalance();
  }, [fetchLiveBalance]);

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
      .channel('driver-wallet-balance:' + profile.id)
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

  const handleCopy = async (id: string) => {
    if (!id || id === 'Pending Setup') return;
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch { alert(`Account ID: ${id}`); }
  };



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

  const activeTrackedTrip=activeRequests.find(r=>r.id===resumeTripId&&r.driver_id===profile.id&&['accepted','in_progress'].includes(r.status))||activeRequests.find(r=>r.driver_id===profile.id&&['accepted','in_progress'].includes(r.status));
  const pendingDispatchRequests=activeRequests.filter(item=>!item.driver_id&&['pending','pending_admin'].includes(item.status));
  const requestAlertVisible=pendingDispatchRequests.length>0&&(!isWorkspaceVisible||activeSection!=='home');
  const alertedRequestIds=useRef(new Set<string>());
  useEffect(()=>{
    const fresh=pendingDispatchRequests.filter(item=>!alertedRequestIds.current.has(item.id));
    fresh.forEach(item=>alertedRequestIds.current.add(item.id));
    if(fresh.length&&requestAlertVisible&&typeof navigator!=='undefined')navigator.vibrate?.([180,90,180]);
  },[pendingDispatchRequests,isWorkspaceVisible,activeSection,requestAlertVisible]);
  const requestAlert=requestAlertVisible?<section role="alert" aria-live="assertive" className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[95] mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-emerald-300 bg-white/95 p-4 text-slate-900 shadow-[0_18px_55px_rgba(15,55,75,.22)] backdrop-blur-xl"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Car size={22}/></span><span className="min-w-0 flex-1"><strong className="block text-sm font-black">New ride request{pendingDispatchRequests.length===1?'':'s'} nearby</strong><small className="mt-0.5 block text-xs text-slate-600">You are online. Open Driver Radar to review and accept an eligible request.</small></span><button type="button" onClick={()=>onOpenRequests?.()} className="min-h-11 shrink-0 rounded-xl bg-emerald-700 px-3 text-xs font-extrabold text-white">View requests</button></section>:null;
  useEffect(() => {
    if (activeSection !== 'home' || activeTrackedTrip || !mapContainer.current) return;
    let disposed = false;
    setMapReady(false); setMapError('');
    loadGoogleMaps(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').then(() => {
      if (disposed || !mapContainer.current) return;
      googleMap.current = new google.maps.Map(mapContainer.current, createMatMoveGoogleMapOptions({ lat: 8.4808, lng: -13.2290 }, 14));
      setMapReady(true);
    }).catch(error => { if (!disposed) setMapError(error.message || 'Could not load the map.'); });
    return () => {
      disposed = true;
      if (googleMap.current) google.maps.event.clearInstanceListeners(googleMap.current);
      googleMap.current = null;
    };
  }, [activeSection, mapRetry, activeTrackedTrip?.id]);

  useEffect(() => {
    if (!profile?.id) return;
    let disposed = false, busy = false, queued = false, loadedSuccessfully = false;
    if (requestsLoadedOwner.current !== profile.id) setRequestsLoading(true);
    setRequestsError('');
    const fetchInitialRequests = async () => {
      if (disposed) return;
      if (busy) { queued = true; return; }
      busy = true; const readVersion = radarMutation.current;
      try {
        const { data, error } = await supabase.rpc('matmove_driver_dispatch_requests');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Invalid radar response.');
        const visible = data.filter((item: any) =>
          item.driver_id === profile.id ||
          (isOnline && !item.driver_id && ['pending', 'pending_admin'].includes(item.status))
        );
        const enriched=await attachTripContacts(visible);
        const cashById = new Map<string, any>();
        await Promise.all(enriched.filter(item => item.payment_method === 'cash' && item.driver_id === profile.id).map(async item => {
          try {
            const status = await readCashRideStatus(item.id);
            if (status.booking?.id === item.id && status.payment) cashById.set(item.id, status.payment);
          } catch { /* Retain the last verified handover state if a read temporarily fails. */ }
        }));
        const withCash = enriched.map(item => ({ ...item, cashPayment:cashById.get(item.id) || null }));
        if (!disposed && readVersion === radarMutation.current) {
          setActiveRequests(previous => withCash.map(item => {
            const old = previous.find(existing => existing.id === item.id);
            return mergeRideRow(old, { ...item, cashPayment:item.cashPayment || old?.cashPayment || null });
          }));
          setNegotiatingId(previous => enriched.some(item => !item.driver_id && item.id === previous && ['pending', 'pending_admin'].includes(item.status)) ? previous : null);
          setRequestsError('');
          loadedSuccessfully = true;
        }
      } catch { if (!disposed) setRequestsError('Could not load ride requests. Check your connection and retry.'); }
      finally {
        busy = false;
        if (!disposed) {
          if (loadedSuccessfully) requestsLoadedOwner.current = profile.id;
          setRequestsLoading(false);
          if (queued) { queued = false; void fetchInitialRequests(); }
        }
      }
    };
    void fetchInitialRequests();
    const refreshOnResume=()=>{if(document.visibilityState!=='hidden'){void fetchInitialRequests();void fetchLiveBalance();}};
    const onVisibility=()=>{if(document.visibilityState==='visible')refreshOnResume();};
    const channel = supabase.channel(`driver-radar-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => { void fetchInitialRequests(); void fetchLiveBalance(); })
      .subscribe(status=>{if(status==='SUBSCRIBED')void fetchInitialRequests();});
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void fetchInitialRequests(); }, 10000);
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('focus',refreshOnResume);
    window.addEventListener('pageshow',refreshOnResume);
    window.addEventListener('online',refreshOnResume);
    return () => {
      disposed = true; void supabase.removeChannel(channel); window.clearInterval(timer);
      document.removeEventListener('visibilitychange',onVisibility);
      window.removeEventListener('focus',refreshOnResume);
      window.removeEventListener('pageshow',refreshOnResume);
      window.removeEventListener('online',refreshOnResume);
    };
  }, [isOnline, profile?.id, requestsRetry]);

  const handleAcceptBooking = async (booking: any) => {
    if (!canTransact || tripMutex.current || !Number.isFinite(Number(booking.fare_amount)) || Number(booking.fare_amount)<=0 || (booking.driver_id && booking.driver_id !== profile.id)) return;
    tripMutex.current = true;
    const userId = profile.id;
    setAcceptingId(booking.id); setRideNotice('');
    try {
      const snapshot = await readRideFares(userId, booking.id);
      if (!mounted.current || currentDriver.current !== userId) return;
      applyDriverFare(snapshot);
      assertDriverFare(snapshot, booking, userId);
      const { data, error } = await supabase.auth.getSession();
      if (error || data.session?.user.id !== userId || !mounted.current) throw new Error('Your account changed. Sign in again.');
      const result = await updateRide('accept', booking.id);
      if (!mounted.current || currentDriver.current !== userId) return;
      radarMutation.current++;
      setActiveRequests(previous => previous.map(item => item.id === booking.id ? mergeRideRow(item, { ...item, ...result.booking, cashPayment: result.payment || item.cashPayment }) : item));
      setNegotiatingId(null);
      setRideNotice(result.pending ? 'Escrow funding is processing. This trip has not been accepted yet; check again using this same request.' : 'Customer debit and escrow funding are confirmed. You can start the trip.');
      await fetchLiveBalance();
    } catch (err: any) {
      if (mounted.current && currentDriver.current === userId) { setRideNotice(err.message || 'Could not verify this fare. Refresh the request.'); setNegotiatingId(booking.id); }
    } finally { tripMutex.current = false; if (mounted.current) setAcceptingId(null); }
  };

  const handleConfirmCashReceived = async (booking: any) => {
    if (!canTransact || tripMutex.current || booking.payment_method !== 'cash') return;
    tripMutex.current = true;
    const userId = profile.id;
    setAcceptingId(booking.id);
    setRideNotice('');
    try {
      const result = await updateRide('cash_confirm', booking.id);
      if (!mounted.current || currentDriver.current !== userId) return;
      radarMutation.current++;
      const payment = result.payment || booking.cashPayment;
      if (payment?.status === 'settled' && result.success === true && result.pending === false) {
        setActiveRequests(previous => previous.filter(item => item.id !== booking.id));
        setRideNotice('');
        setCashSuccessOpen(true);
      } else {
        setActiveRequests(previous => previous.map(item => item.id === booking.id ? mergeRideRow(item, { ...item, ...result.booking, cashPayment: result.payment || item.cashPayment }) : item));
        setRideNotice(result.pending
          ? 'Your cash receipt is recorded. MatMove fee capture is still being verified; do not repeat the cash collection.'
          : 'Your confirmation that you received the physical cash is recorded. The rider must also confirm the handover.');
      }
      await fetchLiveBalance();
    } catch (err: any) {
      if (mounted.current && currentDriver.current === userId) setRideNotice(err.message || 'Cash receipt confirmation could not be verified.');
    } finally {
      tripMutex.current = false;
      if (mounted.current) setAcceptingId(null);
    }
  };

  const handleRefreshCashStatus = async (booking:any) => {
    if (tripMutex.current || booking.payment_method !== 'cash') return;
    tripMutex.current = true; setAcceptingId(booking.id);
    try {
      const status = await readCashRideStatus(booking.id);
      if (!mounted.current || currentDriver.current !== profile.id || status.booking?.id !== booking.id) return;
      radarMutation.current++;
      if (status.success === true && status.pending === false && status.payment?.status === 'settled') {
        setActiveRequests(previous=>previous.filter(item=>item.id!==booking.id));
        setRideNotice('');
        setCashSuccessOpen(true);
      } else {
        setActiveRequests(previous=>previous.map(item=>item.id===booking.id?mergeRideRow(item,{...item,...status.booking,cashPayment:status.payment}):item));
        setRideNotice(status.payment?.riderCashConfirmed?'Customer handover confirmation is recorded. MatMove fee settlement is still being verified.':'Latest server status checked. The customer has not yet confirmed the cash handover. Keep this request open and do not collect again.');
      }
    } catch(err:any) { if (mounted.current) setRideNotice(err?.message||'Could not refresh the cash handover status.'); }
    finally { tripMutex.current=false; if (mounted.current) setAcceptingId(null); }
  };

  const handleCancelRide = async (booking: any) => {
    if (!canTransact || tripMutex.current) return;
    tripMutex.current = true;
    const userId = profile.id;
    setAcceptingId(booking.id); setRideNotice('');
    try {
      const result = await updateRide('cancel', booking.id);
      if (!mounted.current || currentDriver.current !== userId) return;
      radarMutation.current++;
      if (result.redispatched === true) {
        setActiveRequests(previous => previous.filter(item => item.id !== booking.id));
        setRideNotice(booking.payment_method === 'cash'
          ? 'You cancelled before starting. The same booking is back in driver matching, your driver account is excluded, and the original MatMove fee reserve remains protected.'
          : 'You cancelled before starting. The same booking is back in driver matching, your driver account is excluded, and the customer escrow hold remains protected. No second debit or refund was created.');
      } else if (result.reviewRequired === true) {
        setActiveRequests(previous => previous.map(item => item.id === booking.id ? mergeRideRow(item, { ...item, ...result.booking }) : item));
        setRideNotice('This trip had already started or its escrow/reserve state is uncertain. It was not re-dispatched. An Admin investigation has been opened; do not initiate a refund or another transfer.');
      } else if (result.pending) {
        setActiveRequests(previous => previous.map(item => item.id === booking.id ? mergeRideRow(item, { ...item, ...result.booking }) : item));
        setRideNotice('This request needs payment review. Do not collect cash or attempt another transfer.');
      } else {
        setActiveRequests(previous => previous.filter(item => item.id !== booking.id));
        setRideNotice(booking.payment_method === 'cash'
          ? 'Cash ride cancelled and the reserved MatMove fee refund is verified.'
          : 'Trip cancelled successfully. The verified refund has been issued to the customer.');
      }
    } catch (err: any) { if (mounted.current) setRideNotice(err.message); }
    finally { tripMutex.current = false; if (mounted.current) setAcceptingId(null); }
  };

  const handleStartRide = async (booking: any) => {
    if (!canTransact || tripMutex.current) return;
    tripMutex.current = true;
    const userId = profile.id;
    setAcceptingId(booking.id); setRideNotice('');
    try {
      const result = await updateRide('start', booking.id);
      if (!mounted.current || currentDriver.current !== userId) return;
      radarMutation.current++;
      setActiveRequests(previous => previous.map(item => item.id === booking.id ? mergeRideRow(item, { ...item, ...result.booking }) : item));
      setRideNotice(result.pending ? 'Start is processing.' : 'Trip started. The held funds will be released when the customer confirms arrival.');
    } catch (err: any) { if (mounted.current) setRideNotice(err.message); }
    finally { tripMutex.current = false; if (mounted.current) setAcceptingId(null); }
  };

  const closeModals = () => {
    if (isProcessingPayout || isProcessingTransfer) return;
    setIsLoadModalOpen(false); setIsPayoutModalOpen(false); setIsTransferModalOpen(false);
    setPayoutAmount(''); setPayoutPhone(''); setTransferAmount(''); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false); setTransferError(''); setTransferNotice('');
  };



  const executeTransfer = async () => {
    if (isProcessingTransfer) return;
    if (!canTransact) { setTransferError('Wallet access is unavailable.'); return; }
    if (!/^fac-[A-Za-z0-9_-]+$/.test(transferRecipient.trim()) || !transferRecipientDetails?.verified) { setTransferError('Verify a MatMove recipient before sending.'); return; }
    if (!Number.isFinite(Number(transferAmount)) || Number(transferAmount) <= 0) { setTransferError('Enter an amount greater than zero.'); return; }
    setIsProcessingTransfer(true); setTransferError(''); setTransferNotice('');
    try {
      const { response, data, finish } = await walletFetch('/api/create-monime-transfer', { amount: transferAmount, currency: transferCurrency, recipientAccountId: transferRecipient.trim() });
      if (!response.ok) throw new Error(data.error || 'Transfer could not be submitted.');
      const status = String(data?.status || data?.data?.status || 'unknown').toLowerCase();
      if (status === 'unknown' || status === 'review_required') {
        setTransferError(data?.error || 'Transfer status could not be verified. Do not submit another transfer.');
        await fetchLiveBalance();
        return;
      }
      setTransferNotice(status === 'completed' ? 'Transfer completed successfully.' : `Transfer ${status}. Do not create another transfer while it is pending.`);
      if (status === 'completed' || status === 'failed') {
        finish?.(); setTransferAmount(''); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false);
      }
      await fetchLiveBalance();
    } catch (err: any) { setTransferError(err.message || 'Transfer could not be submitted.'); } finally { setIsProcessingTransfer(false); }
  };

  if (!isWorkspaceVisible) return requestAlert;

  const walletCards = (
    <WalletCardsView
      sleWallet={sleWallet}
      usdWallet={usdWallet}
      role="driver"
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
  const displayedTx = txFilter === 'recent' ? validTransactions.slice(0, 5) :validTransactions;

  return (
    <div className="flex-1 bg-slate-50 min-h-screen flex flex-col">
      {requestAlert}
      <CashMonimeSuccess open={cashSuccessOpen} onClose={() => setCashSuccessOpen(false)} />
      {((activeSection === 'home' && rideNotice) || (activeSection === 'wallet' && walletNotice)) && <div role="status" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">{activeSection === 'home' && rideNotice && <p>{rideNotice}</p>}{activeSection === 'wallet' && walletNotice && <p>{walletNotice}</p>}</div>}
      <header className={`mm-role-header sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur ${activeSection === 'wallet' ? 'hidden' : ''}`}>
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 sm:px-3">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-sky-700">Driver Home</p>
            <h2 className="truncate text-base font-black tracking-tight text-slate-900 sm:text-lg">Ride dispatch</h2>
            <p className="hidden text-xs text-slate-500 sm:block">Manage availability and nearby ride requests.</p>
          </div>
          <button type="button" aria-label={checkingGps ? 'Checking GPS' : isOnline ? 'Go offline' : 'Go online'} aria-pressed={isOnline} disabled={checkingGps} onClick={toggleOnline} className={`inline-flex min-h-12 shrink-0 items-center gap-2 rounded-2xl border px-3.5 shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:cursor-wait disabled:opacity-80 sm:px-4 ${isOnline ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-transparent bg-gradient-to-r from-emerald-600 to-sky-600 text-white'}`}>
            {checkingGps ? <Loader2 size={15} className="animate-spin" /> : <span className={`h-2.5 w-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-white'}`} />}
            <span className="text-xs font-extrabold">{checkingGps ? 'CHECKING GPS' : isOnline ? 'GO OFFLINE' : 'GO ONLINE'}</span>
            {!checkingGps && <span className={`rounded-full px-2 py-1 text-[9px] font-black tracking-wide ${isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-white/15 text-white'}`}>{isOnline ? 'ON' : 'OFF'}</span>}
          </button>
        </div>
      </header>
      {activeSection === 'home' && (
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-0 p-0">
          <div className="order-2 relative z-20 -mt-5 max-h-[58dvh] w-full overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-4 shadow-2xl flex flex-col space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-sky-700">Live dispatch</p><h3 className="truncate pt-0.5 text-xl font-black tracking-tight text-slate-900">Nearby ride requests</h3></div>
              <span title={isOnline ? 'MatMove is receiving your verified availability and GPS heartbeat.' : 'Driver is offline.'} aria-label={isOnline ? 'Online. Verified availability and GPS heartbeat active.' : 'Driver offline.'} className={`shrink-0 rounded-full px-3 py-1.5 text-[10px] font-extrabold ${isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
            </div>

            {!isOnline ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-6 text-center">
                <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-white text-slate-500 shadow-sm"><Power size={24}/></span>
                <p className="text-sm font-extrabold text-slate-800">You're offline</p>
                <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-slate-500">Switch to online above when you're ready to receive nearby ride requests.</p>
              </div>
            ) : requestsLoading && !activeRequests.length ? (
              <SkeletonList count={3} />
            ) : requestsError ? (
              <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{requestsError}<button type="button" onClick={() => setRequestsRetry(n => n+1)} className="min-h-11 px-2 font-bold underline">Retry requests</button></p>
            ) : activeRequests.length === 0 ? (
              <div className="border-2 border-dashed border-emerald-300 bg-emerald-50 rounded-2xl p-6 text-center text-emerald-600 animate-pulse">
                <Car size={48} className="mx-auto mb-4" />
                <p className="font-bold">Listening for nearby requests…</p>
              </div>
            ) : (
              <div className="space-y-4">
                {activeRequests.map(r => (
                  <div key={r.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                    <div className="flex justify-between items-start">
                      <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider">
                        {r.service_type}{r.scheduled_time?' · Scheduled':''}
                      </span>
                      <div>
                        <span className="text-2xl font-bold text-slate-900 block text-right">{Number.isFinite(Number(r.fare_amount))&&Number(r.fare_amount)>0?`SLE ${Number(r.fare_amount).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`:'Fare awaiting confirmation'}</span>
                        {Number.isFinite(Number(r.fare_amount))&&Number(r.fare_amount)>0&&<span className="text-[10px] font-bold text-emerald-600 block text-right bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100 mt-1">{r.payment_method === 'cash' ? 'Physical cash due: ' : r.payment_method ? 'Digital · escrow-backed driver share: ' : 'Estimated driver share: '}SLE {(r.fare_amount * 0.85).toFixed(2)}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-xl bg-amber-50/80 px-3 py-2 text-xs font-bold text-amber-900 shadow-sm"><VehicleArtwork type={resolveVehicleKind(r.vehicle_type)} variant="compact" className="h-12 w-20 shrink-0 rounded-lg"/><span>Requested vehicle: {String(r.vehicle_type||'Not recorded').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</span></div>

                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs space-y-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-800"><MapPin size={14} className="text-emerald-500 shrink-0" /> Pickup: {r.pickup_location}</div>
                      <div className="flex items-center gap-2 font-semibold text-slate-800"><Navigation size={14} className="text-blue-500 shrink-0" /> Dropoff: {r.destination_location}</div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-bold text-slate-600 pt-1 border-t border-slate-100">
                      <span className="flex min-w-0 items-center gap-1.5"><User size={14} className="shrink-0 text-slate-400" /> <span className="truncate">{r.driver_id===profile.id ? (r.rider?.full_name || 'Customer') : 'Customer details after acceptance'}</span></span>
                      {r.driver_id===profile.id && String(r.rider?.phone||r.rider?.phone_number||'').trim()
                        ? <a href={`tel:${String(r.rider.phone||r.rider.phone_number).replace(/[^+0-9]/g,'')}`} className="flex shrink-0 items-center gap-1.5 text-emerald-700 underline"><Phone size={14}/> {r.rider.phone||r.rider.phone_number}</a>
                        : <span className="flex shrink-0 items-center gap-1.5 text-slate-500"><Phone size={14}/> Contact protected</span>}
                    </div>

                    {r.scheduled_time&&<p className="text-xs text-slate-600">Scheduled for: {Number.isFinite(Date.parse(r.scheduled_time))?new Date(r.scheduled_time).toLocaleString():'Time needs confirmation'}</p>}
                    {Number.isFinite(Date.parse(r.created_at))&&Date.now()-Date.parse(r.created_at)>24*60*60*1000&&<div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"><b>Older request · over 24 hours</b><p className="mt-1">This request remains visible for reconciliation. Do not collect cash again or assume it is settled. Refresh the verified status or flag the booking for MatMove Support review.</p><a className="mt-2 inline-flex min-h-10 items-center font-bold underline" href={'https://wa.me/23290330362?text='+encodeURIComponent('Please review old MatMove booking '+r.id+'. Current status: '+r.status+'. Cash handover needs reconciliation.')} target="_blank" rel="noreferrer">Flag this old request with support</a></div>}
                    {r.driver_id===profile.id&&['pending','pending_admin'].includes(r.status)&&<p className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-800">Assigned to you. Review the fare and use Accept to continue the verified payment flow.</p>}
                    {['pending', 'pending_admin'].includes(r.status) && (
                      <>
                        <button type="button" onClick={() => void handleAcceptBooking(r)} disabled={!!acceptingId || !canTransact || !!fareBlockReason(r) || !!vehicleBlockReason(r)} className="w-full rounded-xl bg-slate-900 py-3 font-bold text-white disabled:opacity-50">
                          {acceptingId === r.id ? <span className="flex items-center justify-center gap-2"><Loader2 size={18} className="animate-spin"/> Checking request…</span> : Number.isFinite(Number(r.fare_amount))&&Number(r.fare_amount)>0?`Accept SLE ${Number(r.fare_amount).toFixed(2)}`:'Awaiting fare confirmation'}
                        </button>
                        {fareBlockReason(r) && <p role="status" className="text-xs text-amber-900">{fareBlockReason(r)}</p>}
                        {vehicleBlockReason(r) && <p role="status" className="text-xs text-amber-900">{vehicleBlockReason(r)}</p>}
                        {!r.driver_id && r.fare_negotiation_allowed === true && ['ride', 'delivery'].includes(r.service_type) && <button type="button" disabled={!!acceptingId || !canTransact || !Number.isFinite(Number(r.fare_amount)) || Number(r.fare_amount)<=0} onClick={() => setNegotiatingId(previous => previous === r.id ? null : r.id)} className="min-h-11 w-full rounded-xl border px-3 py-2 text-sm font-bold disabled:opacity-50">{negotiatingId === r.id ? 'Hide fare offers' : 'Negotiate fare'}</button>}
                        {!r.driver_id && r.fare_negotiation_allowed === true && negotiatingId === r.id && <FareNegotiation key={`${profile.id}:${r.id}`} userId={profile.id} bookingId={r.id} role="driver" vehicleType={profile.vehicle_type || ''} onFareChange={applyDriverFare} />}
                      </>
                    )}

                    {r.status === 'accepted' && r.driver_id === profile.id && (
                      <div className="flex gap-2">
                        <button onClick={() => void handleStartRide(r)} disabled={acceptingId === r.id} className="flex-1 bg-blue-600 text-white font-bold py-3.5 rounded-xl hover:bg-blue-700 disabled:opacity-50">
                          {acceptingId === r.id ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'Arrived / Start'}
                        </button>
                        <button onClick={() => void handleCancelRide(r)} disabled={acceptingId === r.id} className="flex-1 bg-red-50 text-red-600 border border-red-200 font-bold py-3.5 rounded-xl hover:bg-red-100 disabled:opacity-50">
                          {acceptingId === r.id ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'Cancel & Find Another Driver'}
                        </button>
                      </div>
                    )}

                    {r.status === 'in_progress' && r.driver_id === profile.id && (
                      r.payment_method === 'cash' ? (
                        r.cashPayment?.driverCashConfirmed ? <div className="space-y-2"><div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center text-xs font-semibold text-emerald-900">{r.cashPayment?.riderCashConfirmed ? 'Both parties confirmed. MatMove fee capture is being verified.' : 'Waiting for the customer to confirm the handover. The customer can reopen this same request from Active Requests.'}</div><button type="button" onClick={()=>void handleRefreshCashStatus(r)} disabled={acceptingId===r.id} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 disabled:opacity-50">{acceptingId===r.id?<Loader2 size={16} className="mx-auto animate-spin"/>:'Refresh verified handover status'}</button></div> : <div className="space-y-2">
                          <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-center text-xs font-semibold text-amber-900">
                            Collect the agreed physical cash from the customer. Confirm only after you have actually received it.
                          </div>
                          {!canTransact && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">Cash confirmation is locked because your driver wallet is frozen or awaiting approval. Contact MatMove support before continuing.</p>}
                          <button type="button" onClick={() => void handleConfirmCashReceived(r)} disabled={acceptingId === r.id || !canTransact} className="w-full rounded-xl bg-emerald-700 py-3.5 font-bold text-white disabled:opacity-50">
                            {acceptingId === r.id ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'Confirm Cash Received'}
                          </button>
                        </div>
                      ) : (
                        <div className="w-full bg-amber-100 text-amber-800 font-bold py-3.5 rounded-xl text-center text-sm border border-amber-200 flex items-center justify-center gap-2 shadow-inner">
                          <Loader2 size={16} className="animate-spin" /> Waiting for Rider to Pay…
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {activeTrackedTrip?<div className="order-1 min-w-0 flex-1"><ActiveTripMap key={activeTrackedTrip.id} userId={profile.id} bookingId={activeTrackedTrip.id} driver vehicleType={activeTrackedTrip.matmove_confirmed_vehicle_type || profile.vehicle_type || activeTrackedTrip.vehicle_type}/></div>:          <div style={{height:"clamp(340px, 58dvh, 620px)"}} className="order-1 min-w-0 flex-1 rounded-2xl overflow-hidden relative min-h-[280px] w-full border border-slate-200 bg-slate-100 shadow-inner z-0">
            <div ref={mapContainer} className="absolute inset-0 w-full h-full" /><MapScrollCue/>
            {mapError ? <p role="alert" className="absolute left-3 right-3 top-3 z-10 rounded-xl bg-red-50 p-3 text-sm text-red-800">{mapError}<button type="button" className="min-h-10 px-2 font-bold underline" onClick={() => setMapRetry(n => n+1)}>Retry map</button></p> : !mapReady && <div role="status" aria-label="Loading radar map" className="absolute left-3 right-3 top-3 z-10 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-sm"><div className="mb-3 flex items-center gap-3"><SkeletonBlock className="h-9 w-9 shrink-0" rounded="rounded-full"/><div className="min-w-0 flex-1 space-y-2"><SkeletonBlock className="h-3 w-2/5" rounded="rounded-md"/><SkeletonBlock className="h-3 w-4/5" rounded="rounded-md"/></div></div><SkeletonBlock className="h-20 w-full" rounded="rounded-lg"/></div>}
          </div>}
        </div>
      )}

      {activeSection === 'wallet' && (
        <div className="p-6 max-w-4xl mx-auto w-full space-y-6">
          {walletSetupPanel}
          <h2 className="text-2xl font-bold text-slate-900 mb-4 px-2">My Wallets</h2>
          {walletCards}

          <div className="mm-wallet-access-notice" role="status">
        { !canTransact && <p className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{isFrozen ? 'Your wallet is frozen. Contact support.' : 'Approval pending. Complete verification in Account & Profile; wallet features unlock after administrator approval.'}</p> }
      </div>

      <div id="mm-wallet-transactions" ref={walletTransactionsRef} className="mm-wallet-transaction-anchor">
              <TransactionHistory transactions={transactions} onSelect={setSelectedTx} />
            </div>
        </div>
      )}

      {selectedTx && (
        <TransactionModal tx={selectedTx} onClose={() => setSelectedTx(null)} />
      )}

      {isLoadModalOpen && (
        <WalletTopUp userId={profile.id} allowed={canTransact && hasSleAccount} onClose={() => setIsLoadModalOpen(false)} onPaid={fetchLiveBalance} />
      )}

      {isPayoutModalOpen && (
        <PayoutPanel userId={profile.id} allowed={canTransact && hasSleAccount}
          onClose={() => setIsPayoutModalOpen(false)} onBalanceChange={fetchLiveBalance} />
      )}

      {isGetPaidOpen && <ReceiveMoneyPanel sleWallet={sleWallet} onClose={() => setIsGetPaidOpen(false)} />}

      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/60 p-2 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="Account transfer" className="relative max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
            <button onClick={closeModals} disabled={isProcessingTransfer} className="absolute right-4 top-4 p-2 text-slate-400"><X size={20} /></button>
            <h2 className="mb-1 text-2xl font-bold">Account Transfer</h2>
            <label className="my-4 block text-sm font-bold">Send from<select value={transferCurrency} disabled={isProcessingTransfer || transferConfirmOpen} onChange={e => { setTransferCurrency(e.target.value as 'SLE' | 'USD'); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false); setTransferError(''); setTransferNotice(''); }} className="mt-2 block w-full rounded-xl border p-3"><option value="SLE">SLE wallet → SLE account</option><option value="USD">USD wallet → USD account</option></select></label>
            {transferError && <p role="alert" className="mb-3 text-sm text-red-700">{transferError}</p>}
            {transferNotice && <p role="status" className="mb-3 text-sm text-blue-700">{transferNotice}</p>}
            <p className="mb-3 text-sm text-slate-500">Find a MatMove user by phone or wallet ID, or choose a contact when your browser supports it.</p>
            <div className="mb-5 space-y-4">
              <input type="number" min="0.01" step="0.01" disabled={isProcessingTransfer || transferConfirmOpen} placeholder={`Amount (${transferCurrency})`} value={transferAmount} onChange={e => setTransferAmount(e.target.value)} className="w-full rounded-xl border p-4 text-xl font-bold" />
              <TransferRecipientPicker key={transferCurrency} currency={transferCurrency} disabled={isProcessingTransfer || transferConfirmOpen} online={typeof navigator !== 'undefined' && navigator.onLine} onVerified={recipient => { setTransferRecipient(recipient?.accountId || ''); setTransferRecipientDetails(recipient); }} />
            </div>
            <button onClick={() => setTransferConfirmOpen(true)} disabled={!canTransact || isProcessingTransfer || transferConfirmOpen || !transferAmount || Number(transferAmount) <= 0 || !transferRecipientDetails?.verified} className="flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 p-4 font-bold text-white disabled:opacity-50"><Users size={20}/> Review transfer</button>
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

function DriverTrips({ profile, onResume }: any) {
  return <TripHistory userId={profile.id} role="driver" accountLabel={profile.full_name || 'Driver'} accountEmail={profile.email} onResume={onResume} />;
}

function PolicyModal({ onAccept }: { onAccept: () => void }) {
  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="bg-slate-900 p-6 text-white shrink-0"><h2 className="text-xl font-bold">MatMove Safety & Compliance Policy</h2><p className="text-xs text-slate-400 mt-1">Sierra Leone Road Safety Authority (SLRSA) Guidelines</p></div>
        <div className="p-6 overflow-y-auto flex-1 text-sm text-slate-600 space-y-4">
          <p><strong>1.Compliance with SLRSA:</strong> All users must strictly adhere to the traffic rules and regulations set forth by the Sierra Leone Road Safety Authority.</p>
          <p><strong>2. Liability & Accidents:</strong> MatMove Enterprise acts solely as a technology platform connecting users.</p>
          <p><strong>3. Vehicle Safety:</strong> Drivers must ensure their vehicles are roadworthy, insured, and licensed.</p>
          <p><strong>4. Account Suspension:</strong> Any violation of these safety policies will result in immediate wallet freezing.</p>
          <p className="font-bold text-slate-900 pt-2 border-t">By clicking "I Accept", you acknowledge that you have read and agree to be bound by this policy.</p>
        </div>
        <div className="p-4 border-t bg-slate-50 shrink-0"><button onClick={onAccept} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-xl transition shadow-md">I Accept & Agree</button></div>
      </div>
    </div>
  );
}