import ActiveTripMap from '@/components/ActiveTripMap';
import VehicleArtwork from '@/components/VehicleArtwork';
import { CashMonimeSuccess } from '@/components/CashMonimeSuccess';
import { ProductGallery, catalogMoney, catalogCheckoutAllowed } from '@/components/ProductCatalog';
import FareNegotiation from '@/components/FareNegotiation';
import { useCustomerActiveRide } from '@/lib/useRideNegotiation';
import WalletCardsView from '@/components/WalletCards';
import TransactionHistory from '@/components/TransactionHistory';
import MerchantCheckout from '@/components/MerchantCheckout';
import TripHistory from '@/components/TripHistory';
import PayoutPanel from '@/components/PayoutPanel';
import ReceiveMoneyPanel from '@/components/ReceiveMoneyPanel';
import { RideLocationPicker, TripLocations } from '@/components/RideLocationPicker';
import { WalletTopUp } from '@/components/WalletTopUp';
import { TransactionModal } from '@/components/TransactionModal';
import { useWalletAccess } from '@/lib/useWalletAccess';
import { walletFetch } from '@/lib/apiFetch';
import { updateRide } from '@/services/rideService';
import { useTripRequest } from '@/lib/useTripRequest';
import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Car, CarFront, Bike, Truck, Package, CalendarClock, Plus, Minus, ArrowRight,
  X, ArrowLeft, Smartphone, ArrowDownLeft, ArrowUpRight, Users, ShoppingCart,
  Check, Clock, Loader2, MessageCircle
} from 'lucide-react';

type RiderProfile = {
  id: string;
  role?: string | null;
  full_name?: string | null;
  first_name?: string | null;
  email?: string | null;
  phone?: string | null;
  phone_number?: string | null;
  [key: string]: unknown;
};
type WalletRecord = {
  balance?: number | string | null;
  currency?: string | null;
  monime_account_id?: string | null;
  metadata?: Record<string, unknown>;
  balanceAvailable?: boolean;
  balanceError?: string | null;
  [key: string]: unknown;
};
type RiderPricingRate = { min: number; perKm: number };
type RiderProduct = {
  id: string; name: string; price: number | string;
  currency?: string | null; description?: string | null; whatsapp_number?: string | null; deleted_at?: string | null;
  [key: string]: unknown;
};
type RiderDashboardProps = {
  profile: RiderProfile; wallet?: WalletRecord | null; activeSection?: string;
  initialServiceType?: 'ride' | 'delivery' | 'scheduled';
  onBack?: () => void; resumeTripId?: string | null;
  onOpenTrips?: (bookingId?: string | null) => void; onResumeTrip?: (bookingId: string) => void;
};
const DEFAULT_RIDER_PRICING: Record<string, RiderPricingRate> = {
  bike: { min: 15, perKm: 3 }, keke: { min: 20, perKm: 5 },
  car: { min: 30, perKm: 8 }, van: { min: 50, perKm: 15 }
};
function productWhatsAppUrl(product: RiderProduct): string {
  const phone = String(product?.whatsapp_number || '').replace(/[^0-9]/g, '');
  if (!/^[1-9][0-9]{6,14}$/.test(phone)) return '';
  const productName = String(product?.name || 'this product').trim().slice(0, 120);
  const message = `Hello, I'm interested in ${productName}. Is it still available?`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return fallback;
}

export function RiderDashboard(props: RiderDashboardProps) {
  if (props.activeSection === 'shop') {
    return <RiderShop profile={props.profile} />;
  }

  if (props.activeSection === 'trips') {
    return <RiderTrips profile={props.profile} onResume={props.onResumeTrip} />;
  }

  const deliveryIntent = props.activeSection === 'delivery';
  return <RiderMain
    key={props.profile?.id || 'rider-main'}
    {...props}
    activeSection={deliveryIntent ? 'home' : props.activeSection}
    initialServiceType={deliveryIntent ? 'delivery' : undefined}
  />;
}

function RiderMain({ profile, wallet, activeSection, onBack, resumeTripId, onOpenTrips, initialServiceType }: RiderDashboardProps) {
  const [sleWallet, setSleWallet] = useState<WalletRecord | null>(wallet || null);
  const [rideNotice, setRideNotice] = useState('');
  const [cashSuccessOpen, setCashSuccessOpen] = useState(false);
  const [walletNotice, setWalletNotice] = useState('');
  const balanceBusy = useRef(false);
  const setupBusy = useRef(false);
  const [isSettingUpWallet, setIsSettingUpWallet] = useState(false);
  const [walletSetupError, setWalletSetupError] = useState('');
  const [usdWallet, setUsdWallet] = useState<WalletRecord | null>(null);
  const [walletsLoaded, setWalletsLoaded] = useState(false);
  const usdSetupBusy = useRef(false);
  const [transactions, setTransactions] = useState<Record<string, unknown>[]>([]);
  const [isCreatingUsd, setIsCreatingUsd] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Record<string, unknown> | null>(null);

  const [pricingRates, setPricingRates] = useState<Record<string, RiderPricingRate>>(DEFAULT_RIDER_PRICING);
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [pickupCoords, setPickupCoords] = useState<[number, number] | null>(null);
  const [destinationCoords, setDestinationCoords] = useState<[number, number] | null>(null);

  const [viewMode, setViewMode] = useState<'active' | 'new'>(resumeTripId ? 'active' : 'new');
  const [requestedVehicleType] = useState<'keke' | 'bike' | 'car' | 'van' | null>(() => {
    try {
      const requested = sessionStorage.getItem('matmove:requested-vehicle-type') || localStorage.getItem('matmove:requested-vehicle-type');
      if (requested === 'keke' || requested === 'bike' || requested === 'car' || requested === 'van') {
        sessionStorage.removeItem('matmove:requested-vehicle-type');
        localStorage.removeItem('matmove:requested-vehicle-type');
        return requested;
      }
    } catch { /* The ride form still opens with its default vehicle when storage is unavailable. */ }
    return null;
  });
  const initialRideService = initialServiceType || (requestedVehicleType === 'van' ? 'delivery' : 'ride');
  const [serviceType, setServiceType] = useState<'ride' | 'delivery' | 'scheduled'>(initialRideService);
  useEffect(() => { setServiceType(initialRideService); }, [initialRideService]);
  const [vehicleType, setVehicleType] = useState<'keke' | 'bike' | 'car' | 'van'>(requestedVehicleType || 'car');
  const [offerAmount, setOfferAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'digital' | 'cash'>('digital');
  const [cashEnabled, setCashEnabled] = useState(false);
  const [cashAccountsVerified, setCashAccountsVerified] = useState(false);
  const [cashConfigLoading, setCashConfigLoading] = useState(true);
  const [tripDistanceKm, setTripDistanceKm] = useState<number | null>(null);
  const [scheduledTime, setScheduledTime] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);
  const [passengerCount, setPassengerCount] = useState(1);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [bookingSheetSnap, setBookingSheetSnap] = useState<'collapsed' | 'half' | 'expanded'>('expanded');
  const bookingSheetExpanded = bookingSheetSnap !== 'collapsed';
  const setBookingSheetExpanded = (expanded: boolean) => setBookingSheetSnap(expanded ? 'expanded' : 'collapsed');
  const [routeEditing, setRouteEditing] = useState(true);
  const [bookingSheetDragDelta, setBookingSheetDragDelta] = useState(0);
  const [bookingSheetDragging, setBookingSheetDragging] = useState(false);
  const sheetPointerStart = useRef<number | null>(null);
  const sheetDragStartHeight = useRef(148);
  const sheetDragged = useRef(false);

  const {
    booking: activeBooking,
    setBooking: setActiveBooking,
    loading: tripLoading,
    error: tripError,
    retry: retryTrip,
    applySnapshot: applyFareSnapshot,
    hasUnfinishedBookings,
    hasCashReviewCases
  } = useCustomerActiveRide(profile?.id, resumeTripId || null);

  useEffect(() => {
    if (resumeTripId && activeBooking?.id === resumeTripId) setViewMode('active');
  }, [resumeTripId, activeBooking?.id]);
  const tripRequest = useTripRequest(profile?.id || '');

  useEffect(() => {
    let timer: ReturnType<typeof window.setInterval> | undefined;
    if (activeBooking && activeBooking.status === 'accepted' && activeBooking.accepted_at) {
      const updateElapsed = () => {
        const diff = Math.floor((Date.now() - new Date(activeBooking.accepted_at).getTime()) / 1000);
        setElapsedSeconds(diff >= 0 ? diff : 0);
      };
      updateElapsed();
      timer = setInterval(updateElapsed, 1000);
    } else {
      setElapsedSeconds(0);
    }
    return () => clearInterval(timer);
  }, [activeBooking]);

  const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
  const [isPayoutModalOpen, setIsPayoutModalOpen] = useState(false);




  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isGetPaidOpen, setIsGetPaidOpen] = useState(false);
  const [networkOnline, setNetworkOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);

  useEffect(() => {
    const online = () => setNetworkOnline(true);
    const offline = () => setNetworkOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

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
  const [isProcessingTransfer, setIsProcessingTransfer] = useState(false);

  const [showPolicy, setShowPolicy] = useState(false);

  const { frozen: isFrozen, approved: isApproved } = useWalletAccess(profile?.id);
  const canLoad = !isFrozen && profile?.role === 'rider';
  const canSend = canLoad && isApproved;

  useEffect(() => {
    let live = true;
    setCashConfigLoading(true);
    setCashEnabled(false);
    setCashAccountsVerified(false);
    if (!profile?.id) {
      setCashConfigLoading(false);
      return () => { live = false; };
    }
    void (async () => {
      try {
        const { response, data, finish } = await walletFetch('/api/accept-ride-escrow?action=cash_config', {});
        if (!response.ok) throw new Error('Cash configuration unavailable.');
        finish();
        if (live) {
          setCashEnabled(data?.enabled === true);
          setCashAccountsVerified(data?.accountsVerified === true);
        }
      } catch {
        if (live) { setCashEnabled(false); setCashAccountsVerified(false); }
      } finally {
        if (live) setCashConfigLoading(false);
      }
    })();
    return () => { live = false; };
  }, [profile?.id]);

  useEffect(() => {
    if (serviceType !== 'ride') setPaymentMethod('digital');
  }, [serviceType]);

  useEffect(() => {
    if (tripDistanceKm === null) return;
    const rate = pricingRates?.[vehicleType] || DEFAULT_RIDER_PRICING[vehicleType] || { min: 15, perKm: 3 };
    setOfferAmount(
      Math.max(
        rate.min,
        Math.ceil((rate.min + tripDistanceKm * rate.perKm) / 5) * 5
      ).toString()
    );
  }, [tripDistanceKm, vehicleType, pricingRates]);

  useEffect(() => {
    supabase
      .from('pricing_settings')
      .select('*')
      .then(({ data }) => {
        if (data && data.length > 0) {
          const rates: Record<string, RiderPricingRate> = {};
          data.forEach(r => {
            rates[r.vehicle_type] = {
              min: Number(r.min_fare),
              perKm: Number(r.per_km_rate)
            };
          });
          setPricingRates(rates);
        }
      });
  }, []);

  useEffect(() => {
    if (!profile?.id) return;
    const accepted = localStorage.getItem(`matmove_policy_${profile.id}`);
    if (!accepted) setShowPolicy(true);
  }, [profile?.id]);

  const handleAcceptPolicy = () => {
    if (profile?.id) {
      localStorage.setItem(`matmove_policy_${profile.id}`, 'true');
    }
    setShowPolicy(false);
  };

  const fetchLiveBalance = useCallback(async () => {
    if (!profile?.id || balanceBusy.current) return;
    balanceBusy.current = true;
    setIsRefreshing(true);
    try {
      const { response, data } = await walletFetch('/api/get-live-wallet', {});
      if (!response.ok) throw new Error(data.error || 'Unable to read wallet balances.');

      setSleWallet(data.sleWallet ?? null);
      setUsdWallet(data.usdWallet ?? null);
      setWalletsLoaded(true);
      if (data.transactions) setTransactions(data.transactions);
      setWalletNotice(data.sleWallet?.balanceAvailable === false ? data.sleWallet.balanceError || 'Balance unavailable.' : (data.warnings || []).join(' '));
    } catch (err: unknown) {
      setWalletNotice(!networkOnline ? 'Offline · showing your last confirmed wallet information.' : errorMessage(err, 'Wallet refresh failed.'));
    } finally {
      balanceBusy.current = false;
      setIsRefreshing(false);
    }
  }, [profile?.id, networkOnline]);

  useEffect(() => {
    if (!profile?.id) return;
    void walletFetch('/api/get-live-wallet', { action: 'sync_account_labels' }).catch(() => {});
  }, [profile?.id]);

  const hasSleAccount = /^fac-[A-Za-z0-9_-]+$/.test(String(sleWallet?.monime_account_id || sleWallet?.metadata?.monime_account_id || ''));
  const setupSleWallet = useCallback(async () => {
    if (!networkOnline || !canLoad || setupBusy.current) return;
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
    } catch (error: unknown) {
      setWalletSetupError(errorMessage(error, 'Wallet setup is unavailable. Please retry.'));
    } finally {
      setupBusy.current = false;
      setIsSettingUpWallet(false);
    }
  }, [networkOnline, canLoad, fetchLiveBalance]);

  useEffect(() => {
    if (canLoad && !hasSleAccount) void setupSleWallet();
  }, [canLoad, hasSleAccount, setupSleWallet]);

  const walletSetupPanel = canLoad && !hasSleAccount ? (
    <section role="status" className="m-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-950">
      <p className="font-bold">{isSettingUpWallet ? 'Setting up your SLE wallet…' : 'Finish wallet setup'}</p>
      <p className="mt-1 text-sm">Your dashboard is available. Loading becomes available when your wallet account is ready.</p>
      {walletSetupError && <p role="alert" className="mt-2 text-red-700">{walletSetupError}</p>}
      <button type="button" disabled={isSettingUpWallet} onClick={() => void setupSleWallet()} className="mt-3 rounded-xl bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50">{isSettingUpWallet ? 'Setting up…' : 'Retry wallet setup'}</button>
    </section>
  ) : null;

  useEffect(() => {
    void fetchLiveBalance();
  }, [fetchLiveBalance]);

  const hasUsdAccount = /^fac-[A-Za-z0-9_-]+$/i.test(String(usdWallet?.monime_account_id || usdWallet?.metadata?.monime_account_id || ''));
  const handleCreateUsdWallet = useCallback(async () => {
    if (!networkOnline) { setWalletNotice('Connect to the internet before creating a wallet.'); return; }
    if (!canLoad || usdSetupBusy.current) { if (!canLoad) setWalletNotice('Wallet access is unavailable.'); return; }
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
    } catch (err: unknown) {
      setWalletNotice(errorMessage(err, 'Unable to create USD wallet.'));
    } finally {
      usdSetupBusy.current = false;
      setIsCreatingUsd(false);
    }
  }, [networkOnline, canLoad, fetchLiveBalance]);

  useEffect(() => {
    if (walletsLoaded && networkOnline && canLoad && !hasUsdAccount) void handleCreateUsdWallet();
  }, [walletsLoaded, networkOnline, canLoad, hasUsdAccount, handleCreateUsdWallet]);

  const handleRequest = async () => {
    if (!networkOnline) { setRideNotice('You are offline. Your ride request has not been sent. Reconnect and try again.'); return; }
    if (tripLoading || tripError || activeBooking || isRequesting) return;
    let recoveredSavedRequest = false;
    if (tripRequest.retained) {
      try {
        const restored = await tripRequest.restore();
        recoveredSavedRequest = true;
        if (restored) {
          setActiveBooking(restored);
          setViewMode('active');
          setRideNotice('An earlier request is still active. Open Trips to review that exact booking before making another one.');
          onOpenTrips?.(restored.id);
          return;
        }
      } catch (error: unknown) {
        setRideNotice(errorMessage(error, 'The earlier request could not be verified. Open Trips before trying again.'));
        onOpenTrips?.();
        return;
      }
    }
    if (tripRequest.error && !recoveredSavedRequest) {
      setRideNotice(tripRequest.error);
      return;
    }
    const finalAmount = Number(offerAmount);

    if (!pickupCoords || !destinationCoords) {
      setRideNotice('Please select pickup and destination using address search or map pins.');
      return;
    }

    if (serviceType === 'scheduled' && !scheduledTime) {
      setRideNotice('Select a time for your scheduled request.');
      return;
    }

    if (!/^\d+(\.\d{1,2})?$/.test(offerAmount.trim()) || !Number.isFinite(finalAmount) || finalAmount <= 0 || finalAmount > 1000000) {
      setRideNotice('Enter and review a positive fare with at most two decimal places, up to SLE 1,000,000.');
      return;
    }

    const minFare = pricingRates?.[vehicleType]?.min || DEFAULT_RIDER_PRICING[vehicleType].min;
    if (finalAmount < minFare) {
      setRideNotice(`Minimum fare for ${vehicleType.toUpperCase()} is SLE ${minFare}.`);
      return;
    }

    const fareMinor = Math.round(finalAmount * 100);
    const driverCashMinor = Math.round(fareMinor * 0.85);
    const requiredWalletAmount = paymentMethod === 'cash'
      ? (fareMinor - driverCashMinor) / 100
      : finalAmount;
    if (Number(sleWallet?.balance || 0) < requiredWalletAmount) {
      setRideNotice(paymentMethod === 'cash'
        ? `Insufficient SLE wallet balance. You need SLE ${requiredWalletAmount.toFixed(2)} to secure MatMove's 15% cash-ride fee.`
        : `Insufficient balance. You need SLE ${finalAmount} to request this trip. Please load your wallet.`);
      return;
    }

    setIsRequesting(true);
    setRideNotice('');

    try {
      const details = {
        client_version: 1,
        payment_method: paymentMethod,
        service_type: serviceType,
        vehicle_type: vehicleType,
        pickup_location: pickup,
        destination_location: destination,
        fare_amount: finalAmount.toFixed(2),
        scheduled_time: serviceType === 'scheduled' ? new Date(scheduledTime).toISOString() : null,
        passenger_count: serviceType === 'delivery' ? 1 : passengerCount,
        passenger_name: null,
        pickup_pin: { lat: pickupCoords![1], lng: pickupCoords![0] },
        destination_pin: { lat: destinationCoords![1], lng: destinationCoords![0] }
      };

      const booking = await tripRequest.submit(details);
      setActiveBooking(booking);
      if (paymentMethod === 'cash') void fetchLiveBalance();
      setViewMode('active');
      setRideNotice('');
      onOpenTrips?.(booking.id);
    } catch (err: unknown) {
      setRideNotice(errorMessage(err, 'Trip request could not be confirmed. Check the original request before trying again.'));
    } finally {
      setIsRequesting(false);
    }
  };

  const cancelTrip = async () => {
    if (!networkOnline) { setRideNotice('Connect to the internet before changing this trip. No cancellation was submitted.'); return; }
    if (!activeBooking || isRequesting) return;
    
    if (activeBooking.status === 'accepted') {
      setRideNotice('Cancellation after driver acceptance is unavailable until the agreed cancellation fee is configured. No cancellation or refund has been submitted.');
      return;
    }

    setIsRequesting(true);
    setRideNotice('');
    try {
      const result = await updateRide('cancel', activeBooking.id);
      
      setRideNotice(result.pending ? 'Refund is processing. The cancellation is not settled yet.' : 'Trip cancelled. Any held fare has been returned to your wallet.');
      
      setActiveBooking(result.pending ? { ...activeBooking, ...result.booking } : null);
      await fetchLiveBalance();
    } catch (err: unknown) {
      setRideNotice(errorMessage(err, 'The trip action could not be verified.'));
    } finally {
      setIsRequesting(false);
    }
  };

  const executeRidePayment = async () => {
    if (!networkOnline) { setRideNotice('You are offline. No payment or cash confirmation was submitted. Reconnect and try again.'); return; }
    if (!activeBooking || isRequesting) return;
    setIsRequesting(true);
    setRideNotice('');
    try {
      const result = await updateRide(activeBooking.payment_method === 'cash' ? 'cash_confirm' : 'complete', activeBooking.id);
      if (activeBooking.payment_method === 'cash') {
        const payment = result.payment;
        if (payment?.status === 'settled' && result.success === true && result.pending === false) {
          setRideNotice('');
          setCashSuccessOpen(true);
          setActiveBooking(null);
        } else {
          setRideNotice(payment?.driverCashConfirmed && payment?.riderCashConfirmed
            ? "Both cash confirmations are recorded. MatMove's fee capture is being verified; do not repeat the cash handover."
            : 'Waiting for the assigned driver to confirm receipt. Your cash handover is recorded.');
          setActiveBooking({ ...activeBooking, ...(result.booking || {}), cashPayment: payment || activeBooking.cashPayment });
        }
        await fetchLiveBalance();
        return;
      }
      if (!result.pending && result.payment?.settled !== true) throw new Error('Driver credit is not confirmed.');
      const driverLeg = result.payment?.transfers?.find((leg: { kind?: string; transferId?: string }) => leg.kind === 'driver');
      setRideNotice(`Driver credited SLE ${Number(result.payment.driverEarnings).toFixed(2)}. Receipt: ${driverLeg?.transferId || 'Settled'}.`);
      setActiveBooking(result.pending ? { ...activeBooking, ...result.booking } : null);
      await fetchLiveBalance();
    } catch (err: unknown) {
      setRideNotice(errorMessage(err, 'Ride payment could not be verified.'));
    } finally {
      setIsRequesting(false);
    }
  };

  const closeModals = () => {
    setIsLoadModalOpen(false);
    setIsPayoutModalOpen(false);
    setIsTransferModalOpen(false);
    setIsProcessingTransfer(false);
    setTransferAmount('');
    setTransferRecipient('');
  };

  const executeTransfer = async () => {
    if (isProcessingTransfer) return;
    if (!networkOnline) {
      setTransferError('Connect to the internet before sending a transfer. No transaction has been submitted.');
      return;
    }
    if (!canSend) {
      setTransferError(isFrozen ? 'Your wallet is unavailable.' : 'Verify your identity before transferring.');
      return;
    }
    if (!/^fac-[A-Za-z0-9_-]+$/.test(transferRecipient.trim())) {
      setTransferError('Enter a valid recipient account ID.');
      return;
    }

    setIsProcessingTransfer(true);
    setTransferError('');
    setTransferNotice('');

    try {
      const { response, data, finish } = await walletFetch('/api/create-monime-transfer', {
        amount: transferAmount,
        currency: transferCurrency,
        recipientAccountId: transferRecipient.trim()
      });

      if (!response.ok) throw new Error(data.error || 'Transfer could not be submitted.');

      const status = String(data?.status || data?.data?.status || 'unknown').toLowerCase();
      if (status === 'unknown' || status === 'review_required') {
        setTransferError(data?.error || 'Transfer status could not be verified. Do not submit another transfer.');
        await fetchLiveBalance();
        return;
      }
      setTransferNotice(status === 'completed' ? 'Transfer completed successfully.' : `Transfer ${status}.`);

      if (status === 'completed' || status === 'failed') {
        finish?.();
        setTransferAmount('');
        setTransferRecipient('');
      }

      await fetchLiveBalance();
    } catch (err: unknown) {
      setTransferError(errorMessage(err, 'Transfer failed.'));
    } finally {
      setIsProcessingTransfer(false);
    }
  };

  const WalletCards = (
    <WalletCardsView
      sleWallet={sleWallet}
      usdWallet={usdWallet}
      role="rider"
      refresh={fetchLiveBalance}
      refreshing={isRefreshing}
      createUsd={handleCreateUsdWallet}
      creatingUsd={isCreatingUsd}
    />
  );

  return (
    <div className="flex-1 bg-slate-50 min-h-screen">
      <CashMonimeSuccess open={cashSuccessOpen} onClose={() => setCashSuccessOpen(false)} />
      <header className={`mm-role-header sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur ${activeSection === 'wallet' || activeSection === 'home' ? 'hidden' : ''}`}>
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:gap-4 sm:px-6 sm:py-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold text-slate-900 sm:text-xl">
              {activeSection === 'trips' ? 'Your trips' : activeSection === 'shop' ? 'Shop local' : activeSection === 'delivery' ? 'Package delivery' : 'MatMove'}
            </h1>
          </div>
          <div className="grid shrink-0 grid-cols-3 gap-1 sm:w-auto sm:min-w-[360px] sm:gap-2">
            <button type="button" aria-label="Load wallet" title="Load wallet" onClick={() => setIsLoadModalOpen(true)} disabled={!networkOnline || !canLoad || !hasSleAccount || isSettingUpWallet} className="flex min-h-10 min-w-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-blue-600 px-2 text-xs font-bold text-white disabled:opacity-50 sm:min-h-11 sm:px-4"><ArrowDownLeft size={17} className="sm:hidden"/><span className="hidden sm:inline">Load</span></button>
            <button type="button" aria-label="Withdraw from wallet" title="Withdraw" onClick={() => setIsPayoutModalOpen(true)} disabled={!networkOnline || !canSend || !hasSleAccount} className="flex min-h-10 min-w-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-2 text-xs font-bold text-white disabled:opacity-50 sm:min-h-11 sm:px-4"><ArrowUpRight size={17} className="sm:hidden"/><span className="hidden sm:inline">Withdraw</span></button>
            <button type="button" aria-label="Transfer between wallets" title="Transfer" onClick={() => setIsTransferModalOpen(true)} disabled={!networkOnline || !canSend || !hasSleAccount} className="flex min-h-10 min-w-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-2 text-xs font-bold text-white disabled:opacity-50 sm:min-h-11 sm:px-4"><Smartphone size={17} className="sm:hidden"/><span className="hidden sm:inline">Transfer</span></button>
          </div>
        </div>
      </header>

      {((rideNotice&&!tripRequest.retained) || walletNotice) && (
        <div role="status" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
          {rideNotice&&!tripRequest.retained && <p>{rideNotice}</p>}
          {walletNotice && <p>{walletNotice}</p>}
        </div>
      )}

      {walletSetupPanel}

      <div className="mx-auto max-w-7xl px-0 pt-2 sm:px-4">
        {(activeSection === 'home' || activeSection === 'ride') && hasUnfinishedBookings && !activeBooking && (
          <section className="mx-3 mb-3 rounded-2xl border border-blue-200 bg-blue-50 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-blue-950">{hasCashReviewCases ? 'A previous cash request is under review' : 'You have an unfinished request'}</h2>
                <p className="mt-1 text-xs leading-5 text-blue-900">{hasCashReviewCases ? 'Your original cash case is safely preserved. Review it in Trips; do not make a duplicate payment.' : 'Open Trips to review the original request and continue from its saved status.'}</p>
              </div>
              <button type="button" onClick={() => onOpenTrips?.()} className="min-h-10 shrink-0 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white">{hasCashReviewCases ? 'Review in Trips' : 'Open Trips'}</button>
            </div>
            {hasCashReviewCases && <details className="mt-2 border-t border-blue-200 pt-2 text-xs text-blue-900">
              <summary className="min-h-9 cursor-pointer font-bold">View cash review details</summary>
              <p className="pb-1 leading-5">Its live dispatch has been closed. The original cash-return confirmations and fee reserve remain preserved for MatMove Support. No cash settlement or refund has been recorded. You can make a fresh request while the case remains visible in Trips.</p>
            </details>}
          </section>
        )}
      </div>
      <div className="mx-auto max-w-7xl space-y-4 px-0 pb-8 sm:px-4">
        {(activeSection === 'home' || activeSection === 'ride' || !activeSection) && (
          <div className="relative flex min-h-[100dvh] min-w-0 flex-col gap-0 overflow-visible">
            {(activeBooking || (pickupCoords && destinationCoords && !routeEditing)) && <div id="mm-ride-booking-sheet" data-snap-state={bookingSheetSnap} className="mm-ride-booking-sheet fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto w-full max-w-5xl min-h-[148px] max-h-[min(66dvh,700px)] overscroll-contain overflow-y-auto rounded-t-[2rem] bg-white/92 px-4 pb-5 pt-3 shadow-[0_-18px_50px_rgba(15,23,42,0.2)] backdrop-blur-2xl space-y-4 sm:px-6" style={{height:bookingSheetDragging?'clamp(148px,calc('+sheetDragStartHeight.current+'px - '+bookingSheetDragDelta+'px),min(66dvh,700px))':bookingSheetSnap==='expanded'?'min(66dvh,700px)':bookingSheetSnap==='half'?'min(38dvh,390px)':'148px',transition:bookingSheetDragging?'none':'height 380ms cubic-bezier(.22,1,.36,1)',willChange:'height'}}>
              <button type="button" aria-label={bookingSheetSnap==='collapsed'?'Expand ride planning panel':bookingSheetSnap==='half'?'Expand or collapse ride planning panel':'Collapse ride planning panel'} aria-controls="mm-ride-booking-sheet" aria-expanded={bookingSheetExpanded} onPointerDown={event=>{sheetDragged.current=false;sheetPointerStart.current=event.clientY;const max=Math.min(window.innerHeight*.66,700),half=Math.min(max,Math.max(190,window.innerHeight*.38));sheetDragStartHeight.current=bookingSheetSnap==='expanded'?max:bookingSheetSnap==='half'?half:148;setBookingSheetDragging(true);setBookingSheetDragDelta(0);event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>{if(sheetPointerStart.current!==null){const max=Math.min(window.innerHeight*.66,700),delta=event.clientY-sheetPointerStart.current;setBookingSheetDragDelta(Math.max(sheetDragStartHeight.current-max,Math.min(sheetDragStartHeight.current-148,delta)));}}} onPointerUp={event=>{const startY=sheetPointerStart.current;if(startY===null)return;const delta=event.clientY-startY;if(Math.abs(delta)>6){sheetDragged.current=true;const max=Math.min(window.innerHeight*.66,700),half=Math.min(max,Math.max(190,window.innerHeight*.38)),height=Math.max(148,Math.min(max,sheetDragStartHeight.current-delta)),snaps=[{position:'collapsed' as const,height:148},{position:'half' as const,height:half},{position:'expanded' as const,height:max}];snaps.sort((a,b)=>Math.abs(a.height-height)-Math.abs(b.height-height));setBookingSheetSnap(snaps[0].position);}sheetPointerStart.current=null;setBookingSheetDragDelta(0);setBookingSheetDragging(false);}} onPointerCancel={()=>{sheetPointerStart.current=null;setBookingSheetDragDelta(0);setBookingSheetDragging(false);}} onClick={()=>{if(sheetDragged.current){sheetDragged.current=false;return;}setBookingSheetSnap(value=>value==='collapsed'?'half':value==='half'?'expanded':'collapsed');}} className="mx-auto flex h-7 w-20 touch-none select-none items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><span className="h-1.5 w-12 rounded-full bg-slate-300"/></button><div><p className="text-[11px] font-extrabold uppercase tracking-[.18em] text-emerald-700">Move around Freetown</p><p className="mt-1 text-sm text-slate-500">Choose a service, set your route and review your fare.</p></div>
              {(tripError || tripRequest.error || (rideNotice && !tripRequest.retained)) && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
                  {tripRequest.error || (rideNotice && !tripRequest.retained) || tripError}
                  {tripError && <button type="button" onClick={retryTrip} className="min-h-11 px-2 font-bold underline">Retry trip</button>}
                </p>
              )}
              {tripRequest.retained && (
                <section role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
                  <p className="font-extrabold text-amber-950">An earlier request needs checking</p>
                  <p className="mt-1 text-sm text-amber-900">MatMove retained the original request reference. Open Trips to check that exact booking before attempting another request.</p>
                  <button type="button" onClick={() => onOpenTrips?.()} className="mt-3 min-h-11 rounded-xl bg-amber-900 px-4 font-bold text-white">Go to Trips</button>
                </section>
              )}

              {tripLoading && !activeBooking && viewMode === 'active' ? (
                <div className="grid grid-cols-1 gap-4 animate-pulse">
                  <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
                    <div className="h-6 bg-slate-200 rounded w-1/2"></div>
                    <div className="h-12 bg-slate-100 rounded-xl"></div>
                    <div className="h-12 bg-slate-100 rounded-xl"></div>
                  </div>
                </div>
              ) : null}

              {viewMode === 'new' || (!activeBooking && viewMode === 'active') ? (
                <>
                  {serviceType !== 'delivery' && <div className="mb-4">
                    <div className="mb-2 flex items-end justify-between gap-3"><div><label className="block text-xs font-extrabold text-slate-800">Who is travelling?</label><p className="mt-1 text-[10px] text-slate-500">Choose up to three passengers</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-500">Max 3</span></div>
                    <div className="grid grid-cols-3 gap-2">
                      {[1, 2, 3].map(count => (
                        <button key={count} type="button" onClick={() => setPassengerCount(count)} aria-pressed={passengerCount===count}
                          className={`flex min-h-[94px] flex-col items-center justify-center gap-2 rounded-2xl border p-2 transition duration-200 ${passengerCount===count?'border-emerald-400 bg-gradient-to-br from-emerald-50 to-white text-emerald-900 shadow-[0_8px_20px_rgba(5,150,105,.1)] ring-1 ring-emerald-200':'border-slate-200 bg-white text-slate-600 hover:border-emerald-200 hover:shadow-sm'}`}>
                          <span className="flex h-8 items-end justify-center gap-0.5" aria-hidden="true">{Array.from({length:count},(_,index)=><svg key={index} viewBox="0 0 22 30" className="h-7 w-5" fill="none"><circle cx="11" cy="6" r="4" fill={passengerCount===count?'#07865f':'#8193a3'}/><path d="M5 27v-7c0-4 2-7 6-7s6 3 6 7v7M3 21h16M8 15l-3 6m9-6 3 6" stroke={passengerCount===count?'#07865f':'#8193a3'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>)}</span>
                          <span className="text-xs font-black">{count} {count===1?'passenger':'passengers'}</span>
                          <span className="text-[9px] font-semibold text-slate-400">{count===1?'Solo trip':count===2?'Two travelling':'Small group'}</span>
                        </button>
                      ))}
                    </div>
                  </div>}

                  <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1.5" aria-label="Choose a booking service">
                    <button
                      onClick={() => setServiceType('ride')}
                      aria-pressed={serviceType === 'ride'} className={`min-h-[4.5rem] rounded-xl px-2 py-3 text-xs font-extrabold flex flex-col items-center justify-center gap-1.5 transition ${serviceType === 'ride' ? 'bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-100' : 'text-slate-500 hover:bg-white/70'}`}
                    >
                      <Car size={16} /> Ride
                    </button>
                    <button
                      onClick={() => setServiceType('delivery')}
                      aria-pressed={serviceType === 'delivery'} className={`min-h-[4.5rem] rounded-xl px-2 py-3 text-xs font-extrabold flex flex-col items-center justify-center gap-1.5 transition ${serviceType === 'delivery' ? 'bg-white text-orange-700 shadow-sm ring-1 ring-orange-100' : 'text-slate-500 hover:bg-white/70'}`}
                    >
                      <Package size={16} /> Delivery
                    </button>
                    <button
                      onClick={() => setServiceType('scheduled')}
                      aria-pressed={serviceType === 'scheduled'} className={`min-h-[4.5rem] rounded-xl px-2 py-3 text-xs font-extrabold flex flex-col items-center justify-center gap-1.5 transition ${serviceType === 'scheduled' ? 'bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-100' : 'text-slate-500 hover:bg-white/70'}`}
                    >
                      <CalendarClock size={16} /> Schedule
                    </button>
                  </div>

                  <div className="space-y-3" hidden={routeEditing}>
                    <div><div className="mb-2 flex items-center justify-between"><span className="text-xs font-extrabold text-slate-800">Choose your vehicle</span><span className="text-[10px] font-semibold text-slate-400">Tap to select</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(['keke', 'bike', 'car', 'van'] as const).map(v => {
                        const label = v === 'bike' ? 'Bike' : v === 'keke' ? 'Keke' : v === 'car' ? 'Car' : 'Van';
                        const selected = vehicleType === v;
                        const VehicleIcon = v === 'bike' ? Bike : v === 'van' ? Truck : CarFront;
                        const detail = v==='keke'?'City three-wheeler':v==='bike'?'Quick solo ride':v==='car'?'Comfort ride':'Extra space';
                        return (
                          <button key={v} type="button" onClick={() => setVehicleType(v)} aria-label={`Choose ${label}`} aria-pressed={selected}
                            className={`group relative flex min-h-[132px] flex-col items-center justify-between overflow-hidden rounded-2xl border px-2 py-2.5 text-center transition duration-200 ${selected ? 'border-emerald-400 bg-gradient-to-br from-emerald-50 via-white to-sky-50 shadow-[0_8px_24px_rgba(5,150,105,.12)] ring-1 ring-emerald-200' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md'}`}>
                            <span className="relative flex h-[76px] w-full items-center justify-center rounded-xl"><VehicleArtwork type={v} variant="compact" className="h-full w-full rounded-xl"/>{selected&&<span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm"><Check size={12} strokeWidth={3}/></span>}</span>
                            <span className="mt-1 flex items-center justify-center gap-1 text-xs font-black text-slate-900"><VehicleIcon size={12} aria-hidden="true" />{label}</span><span className="block text-[9px] font-medium text-slate-400">{detail}</span>
                          </button>
                        );
                      })}
                    </div></div>

                    <p className="text-xs leading-5 text-slate-500">Choose pickup and destination on the map above. MatMove will preview your route and estimate the fare.</p>

                    <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-slate-500 font-bold text-sm px-2">Total Fare (SLE)</span>
                        <input
                          type="number"
                          placeholder="Amount"
                          value={offerAmount}
                          onChange={e => setOfferAmount(e.target.value)}
                          className="w-full outline-none text-lg bg-transparent font-bold text-slate-900 text-right pr-2"
                        />
                        <div className="flex gap-1">
                          <button
                            onClick={() => setOfferAmount(prev => Math.max(pricingRates[vehicleType]?.min || 1, (Number(prev) || 1) - 5).toString())}
                            className="w-8 h-8 flex items-center justify-center bg-white border rounded-lg text-slate-600 hover:bg-slate-100"
                          >
                            <Minus size={16} />
                          </button>
                          <button
                            onClick={() => setOfferAmount(prev => ((Number(prev) || 1) + 5).toString())}
                            className="w-8 h-8 flex items-center justify-center bg-white border rounded-lg text-slate-600 hover:bg-slate-100"
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      </div>

                      {Number(offerAmount) > 0 && (
                        <div className="flex justify-between items-center bg-white p-2 rounded border border-slate-100 shadow-sm mt-2">
                          <div className="text-[11px] font-bold text-emerald-600">Driver Earns: SLE {(Number(offerAmount) * 0.85).toFixed(2)}</div>
                          <div className="text-[11px] font-bold text-rose-500">Platform Fee: SLE {(Number(offerAmount) * 0.15).toFixed(2)}</div>
                        </div>
                      )}
                    </div>



                    {serviceType === 'ride' && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <label className="block text-xs font-bold text-slate-700">
                          Payment method
                          <select
                            value={paymentMethod}
                            disabled={cashConfigLoading || !cashEnabled}
                            onChange={e => setPaymentMethod(e.target.value as 'digital' | 'cash')}
                            className="mt-2 w-full rounded-lg border p-3 text-sm font-semibold disabled:bg-slate-100"
                          >
                            <option value="digital">Digital wallet — full fare escrow</option>
                            <option value="cash" disabled={!cashEnabled}>Physical cash + 15% SLE wallet fee</option>
                          </select>
                        </label>
                        {cashConfigLoading ? (
                          <p className="mt-2 text-xs text-slate-500">Checking cash collection availability…</p>
                        ) : !cashEnabled ? (
                          <p className="mt-2 text-xs text-amber-800">{cashAccountsVerified ? 'Both Monime SLE accounts are verified. Physical cash rides remain disabled until MatMove completes final production approval.' : 'Physical cash rides are not enabled yet. MatMove is still verifying the separate escrow and platform-fee accounts.'}</p>
                        ) : null}
                        {paymentMethod === 'cash' && Number(offerAmount) > 0 && (() => {
                          const fareMinor = Math.round(Number(offerAmount) * 100);
                          const driverCashMinor = Math.round(fareMinor * 0.85);
                          const feeMinor = fareMinor - driverCashMinor;
                          return (
                            <p className="mt-2 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                              Driver receives {'SLE ' + (driverCashMinor / 100).toFixed(2)} in physical cash. MatMove secures {'SLE ' + (feeMinor / 100).toFixed(2)} from your SLE wallet into escrow, then releases it to the platform fee account after both rider and driver confirm the handover. Your total fare remains {'SLE ' + (fareMinor / 100).toFixed(2)}.
                            </p>
                          );
                        })()}
                      </div>
                    )}

                    {serviceType === 'scheduled' && (
                      <div className="flex items-center gap-2 border p-3 rounded-xl">
                        <CalendarClock size={16} className="text-emerald-600" />
                        <input
                          type="datetime-local"
                          value={scheduledTime}
                          onChange={e => setScheduledTime(e.target.value)}
                          className="w-full outline-none text-sm bg-transparent"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    onClick={handleRequest}
                    disabled={isRequesting || routeEditing || !tripRequest.ready || (!!tripRequest.error && !tripRequest.retained)}
                    className="w-full bg-slate-900 text-white font-bold py-3.5 rounded-xl hover:bg-slate-800 transition shadow-md mt-4"
                  >
                    {isRequesting || tripRequest.working ? <Loader2 size={20} className="animate-spin mx-auto" /> : tripRequest.retained ? 'Check Original Request' : 'Confirm Request'}
                  </button>
                </>
              ) : (
                <div className="text-center py-6">
                  {activeBooking && (activeBooking.status === 'accepted' || activeBooking.status === 'in_progress') ? (
                    <>
                      <Car size={44} className="text-emerald-600 mx-auto mb-3" />
                      <h4 className="font-bold text-lg text-slate-900">
                        {activeBooking.status === 'in_progress' ? 'Your trip is in progress' : 'Driver accepted · on the way'}
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">
                        {activeBooking.payment_method === 'cash'
                          ? 'Cash ride: driver receives SLE ' + (Math.round(Math.round(Number(activeBooking.fare_amount || 0) * 100) * 0.85) / 100).toFixed(2) + ' physically; MatMove\'s 15% fee is reserved digitally.'
                          : 'Fare (SLE ' + Number(activeBooking.fare_amount || 0).toLocaleString() + ') held securely in Escrow.'}
                      </p>

                      <div className="mt-4 mb-4 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-left">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700">{activeBooking.status==='in_progress'?'Your driver':'Your driver is arriving'}</span>
                        <span className="mt-1 block text-sm font-bold text-slate-900">{activeBooking.driver?.full_name||'Driver details syncing…'}</span>
                        <span className="mt-1 block text-xs font-semibold text-emerald-900">Driver vehicle: {String(activeBooking.matmove_confirmed_vehicle_type||activeBooking.driver?.vehicle_type||'Awaiting vehicle verification').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</span><span className="block text-[11px] text-emerald-800">Requested vehicle: {String(activeBooking.vehicle_type||'Not recorded').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</span>
                        {String(activeBooking.driver?.phone||activeBooking.driver?.phone_number||'').trim()
                          ? <a href={`tel:${String(activeBooking.driver.phone||activeBooking.driver.phone_number).replace(/[^+0-9]/g,'')}`} className="mt-2 inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-bold text-emerald-800 underline"><Smartphone size={13}/>{activeBooking.driver.phone||activeBooking.driver.phone_number}</a>
                          : <span className="mt-1 block text-xs text-amber-800">Driver phone is syncing. Rechecking live trip details…</span>}
                      </div>

                      {activeBooking.status === 'accepted' && activeBooking.payment_method !== 'cash' && (
                        <div className={`p-3 rounded-2xl border text-xs mb-3 space-y-1 ${elapsedSeconds <= 300 ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                          <div className="flex items-center gap-1.5 font-bold">
                            <Clock size={15} />
                            {elapsedSeconds <= 300 ? (
                              <span>Free Cancellation: {Math.floor((300 - elapsedSeconds) / 60)}:{(300 - elapsedSeconds) % 60 < 10 ? '0' : ''}{(300 - elapsedSeconds) % 60}</span>
                            ) : (
                              <span>Late Cancellation: 1% Fee Applies (Split 50/50)</span>
                            )}
                          </div>
                        </div>
                      )}

                      {activeBooking.status === 'accepted' && activeBooking.payment_method === 'cash' && (
                        <p className="mb-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Accepted cash rides cannot be cancelled by the rider through the app under the current policy. Contact MatMove support for review.</p>
                      )}

                      {activeBooking.status === 'accepted' && activeBooking.payment_method !== 'cash' && (
                        <button onClick={cancelTrip} disabled={isRequesting} className="mb-2 text-rose-600 font-bold border border-rose-200 bg-rose-50 p-2.5 rounded-xl w-full text-xs">
                          Cancel Trip & Release Hold
                        </button>
                      )}

                      {activeBooking.status === 'in_progress' && activeBooking.payment_method === 'cash' && <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{activeBooking.cashPayment?.driverCashConfirmed ? 'The assigned driver has confirmed cash received.' : 'Waiting for the assigned driver to confirm receipt.'} {activeBooking.cashPayment?.riderCashConfirmed ? 'Your cash handover is recorded.' : 'Confirm only after handing over the physical cash.'} MatMove's fee capture is being verified after both confirmations.</p>}
                      {activeBooking.status === 'in_progress' && (
                        <button
                          onClick={executeRidePayment}
                          disabled={isRequesting || (activeBooking.payment_method === 'cash' && activeBooking.cashPayment?.riderCashConfirmed)}
                          className="w-full bg-emerald-600 text-white font-bold py-3.5 rounded-xl text-xs hover:bg-emerald-700 transition shadow-lg flex items-center justify-center gap-2"
                        >
                          {isRequesting ? <Loader2 size={18} className="animate-spin" /> : activeBooking.payment_method === 'cash' ? (activeBooking.cashPayment?.riderCashConfirmed ? 'Cash handover confirmed' : 'Confirm Cash Handed to Driver') : 'Confirm Arrival & Release Driver Payment'}
                        </button>
                      )}
                    </>
                  ) : activeBooking ? (
                    <>
                      <Loader2 size={36} className="animate-spin text-orange-600 mx-auto mb-3" />
                      <h4 className="font-bold text-base text-slate-900">
                        {activeBooking.status === 'cash_reserve_pending' ? 'Securing MatMove cash fee…' : activeBooking.status === 'cash_review_required' ? 'Cash payment requires support review' : activeBooking.status === 'pending_admin' ? 'Request sent to Dispatch...' : 'Searching for Drivers...'}
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">{activeBooking.status === 'cash_reserve_pending' ? 'Your request stays hidden from drivers until the 15% fee reserve is verified.' : activeBooking.status === 'cash_review_required' ? 'This request has not been released to drivers. Do not submit another payment.' : 'Please wait while nearby drivers review your request.'}</p>
                      <button onClick={cancelTrip} className="text-rose-600 text-xs font-bold hover:underline mt-3">Cancel Request</button>
                    </>
                  ) : null}

                  {activeBooking && activeBooking.payment_method !== 'cash' && ['pending', 'pending_admin'].includes(activeBooking.status) && ['ride', 'delivery'].includes(activeBooking.service_type) && (
                    <div className="mt-3 text-left">
                      <FareNegotiation key={`${profile?.id}:${activeBooking.id}`} userId={profile?.id} bookingId={activeBooking.id} role="rider" onFareChange={applyFareSnapshot} />
                    </div>
                  )}
                </div>
              )}
            </div>}

            <div className="order-1 min-w-0">
              {activeBooking && ['accepted', 'in_progress'].includes(activeBooking.status) ? (
                <ActiveTripMap key={activeBooking.id} userId={profile?.id} bookingId={activeBooking.id} />
              ) : (
                <RideLocationPicker
                  layout="map-first"
                  key={profile?.id || 'location-picker'}
                  userId={profile?.id}
                  onBack={onBack}
                  hasSelectedRoute={Boolean(pickupCoords && destinationCoords)}
                  onBackToSelection={() => { setRouteEditing(true); setViewMode('new'); setBookingSheetExpanded(true); }}
                  bookingReady={Boolean(pickupCoords && destinationCoords && !routeEditing)}
                  bookingSheetExpanded={bookingSheetExpanded}
                  onRouteEditingChange={setRouteEditing}
                  onChange={(selection: TripLocations) => {
                    const ready = Boolean(selection.pickup && selection.destination);
                    if (ready) { setBookingSheetExpanded(true); setViewMode('new'); }
                    setPickup(selection.pickup?.address || '');
                    setDestination(selection.destination?.address || '');
                    setPickupCoords(selection.pickup?.coords || null);
                    setDestinationCoords(selection.destination?.coords || null);
                    setTripDistanceKm(selection.distanceKm);

                    if (selection.distanceKm !== null) {
                      const rate = pricingRates?.[vehicleType] || DEFAULT_RIDER_PRICING[vehicleType] || { min: 15, perKm: 3 };
                      setOfferAmount(
                        Math.max(
                          rate.min,
                          Math.ceil((rate.min + selection.distanceKm * rate.perKm) / 5) * 5
                        ).toString()
                      );
                    } else {
                      setOfferAmount('');
                    }
                  }}
                />
              )}
            </div>
          </div>
        )}

        {activeSection === 'wallet' && (
          <div className="w-full space-y-6">
            <h2 className="text-2xl font-bold text-slate-900 mb-4 px-2">My Wallets</h2>
            {WalletCards}
            <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-sm flex flex-col items-center text-center mt-6">
              <h3 className="text-xl font-bold text-slate-900 mb-2">Wallet Actions</h3>
              <p className="text-sm text-slate-500 mb-8">Load your wallet anytime. Verify your identity to transfer or withdraw.</p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 w-full">
                <button
                  onClick={() => setIsLoadModalOpen(true)}
                  disabled={!networkOnline || !canLoad || !hasSleAccount || isSettingUpWallet}
                  className="flex min-h-[112px] w-full flex-col items-center justify-center gap-3 rounded-2xl bg-blue-50 px-3 py-4 text-center font-bold text-blue-700 shadow-sm transition hover:bg-blue-100 hover:shadow-md active:scale-[.985] disabled:opacity-50 sm:min-h-[132px] sm:gap-3 sm:px-4"
                >
                  <div className="p-3 bg-white rounded-full shadow-sm"><ArrowDownLeft size={24} /></div>
                  Load
                </button>

                <button
                  onClick={() => setIsPayoutModalOpen(true)}
                  disabled={!networkOnline || !canSend || !hasSleAccount}
                  className="flex min-h-[112px] w-full flex-col items-center justify-center gap-3 rounded-2xl bg-emerald-50 px-3 py-4 text-center font-bold text-emerald-700 shadow-sm transition hover:bg-emerald-100 hover:shadow-md active:scale-[.985] disabled:opacity-50 sm:min-h-[132px] sm:gap-3 sm:px-4"
                >
                  <div className="grid h-12 w-12 place-items-center rounded-full bg-white shadow-sm"><ArrowUpRight size={24} /></div> Withdraw
                </button>

                <button
                  onClick={() => setIsTransferModalOpen(true)}
                  disabled={!networkOnline || !canSend || !hasSleAccount}
                  className="flex min-h-[112px] w-full flex-col items-center justify-center gap-3 rounded-2xl bg-purple-50 px-3 py-4 text-center font-bold text-purple-700 shadow-sm transition hover:bg-purple-100 hover:shadow-md active:scale-[.985] disabled:opacity-50 sm:min-h-[132px] sm:gap-3 sm:px-4"
                >
                  <div className="p-3 bg-white rounded-full shadow-sm"><Users size={24} /></div>
                  Transfer
                </button>

                <button type="button" onClick={() => setIsGetPaidOpen(true)} className="flex min-h-[112px] w-full flex-col items-center justify-center gap-3 rounded-2xl bg-indigo-50 px-3 py-4 text-center font-bold text-indigo-700 shadow-sm transition hover:bg-indigo-100 hover:shadow-md active:scale-[.985] sm:min-h-[132px] sm:gap-3 sm:px-4"><div className="p-3 bg-white rounded-full shadow-sm"><Smartphone size={24} /></div>Get Paid</button>
              </div>
            </div>

            <TransactionHistory transactions={transactions} onSelect={setSelectedTx} />
          </div>
        )}
      </div>

      {selectedTx && <TransactionModal tx={selectedTx} onClose={() => setSelectedTx(null)} />}
      {isLoadModalOpen && (
        <WalletTopUp userId={profile?.id} allowed={networkOnline && canLoad && hasSleAccount} onClose={() => setIsLoadModalOpen(false)} onPaid={fetchLiveBalance} />
      )}
      {isPayoutModalOpen && (
        <PayoutPanel userId={profile?.id} allowed={networkOnline && canSend && hasSleAccount} onClose={() => setIsPayoutModalOpen(false)} onBalanceChange={fetchLiveBalance} />
      )}

      {isGetPaidOpen && <ReceiveMoneyPanel sleWallet={sleWallet} onClose={() => setIsGetPaidOpen(false)} />}

      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/60 p-2 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="mm-rider-transfer-title" className="relative max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-8">
            <button onClick={closeModals} disabled={isProcessingTransfer} className="absolute top-4 right-4 text-slate-400"><X size={20} /></button>
            <h2 id="mm-rider-transfer-title" className="text-2xl font-bold mb-1">Account Transfer</h2>
            <label className="block my-4 text-sm font-bold">
              Send from
              <select
                value={transferCurrency}
                disabled={isProcessingTransfer}
                onChange={e => { setTransferCurrency(e.target.value as 'SLE' | 'USD'); setTransferError(''); setTransferNotice(''); }}
                className="block w-full rounded-xl border p-3 mt-2"
              >
                <option value="SLE">SLE wallet → SLE account</option>
                <option value="USD">USD wallet → USD account</option>
              </select>
            </label>

            {transferError && <p role="alert" className="mb-3 text-sm text-red-700 font-bold">{transferError}</p>}
            {transferNotice && <p role="status" className="mb-3 text-sm text-emerald-700 font-bold">{transferNotice}</p>}

            <div className="space-y-4 mb-6">
              <input
                type="number"
                placeholder={`Amount (${transferCurrency})`}
                value={transferAmount}
                disabled={isProcessingTransfer}
                onChange={e => setTransferAmount(e.target.value)}
                className="w-full border p-4 rounded-xl font-bold text-xl outline-none focus:border-purple-500"
              />
              <input
                type="text"
                disabled={isProcessingTransfer}
                placeholder="Recipient Account ID (e.g. fac-k6V8...)"
                value={transferRecipient}
                onChange={e => setTransferRecipient(e.target.value)}
                className="w-full border p-4 rounded-xl font-bold text-sm outline-none bg-white focus:border-purple-500"
              />
            </div>

            <button
              onClick={executeTransfer}
              disabled={!networkOnline || !canSend || !hasSleAccount || isProcessingTransfer || !transferAmount || !transferRecipient}
              className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold p-4 rounded-xl flex justify-center items-center gap-2 transition disabled:opacity-50"
            >
              {isProcessingTransfer ? <Loader2 size={20} className="animate-spin" /> : <Users size={20} />}
              Send Transfer
            </button>
          </div>
        </div>
      )}

      {showPolicy && <PolicyModal onAccept={handleAcceptPolicy} />}
    </div>
  );
}

function RiderShop({ profile }: { profile: RiderProfile }) {
  const [products, setProducts] = useState<RiderProduct[]>([]);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<RiderProduct | null>(null);
  const [productDetailOpen, setProductDetailOpen] = useState(false);
  const [orderQty, setOrderQty] = useState(1);
  const checkoutDialog = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = checkoutDialog.current;
    if (orderModalOpen && dialog && !dialog.open) dialog.showModal();
    else if (!orderModalOpen && dialog?.open) dialog.close();
  }, [orderModalOpen]);
  const cartWriteLock = useRef(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartNotice, setCartNotice] = useState('');
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState('');

  const fetchShopProducts = useCallback(async () => {
    setProductsLoading(true); setProductsError('');
    try {
      const result = await supabase.from('products').select('*').is('deleted_at',null).order('created_at', { ascending: false });
      if (result.error) throw result.error;
      setProducts(result.data || []);
    } catch {
      setProductsError('Could not load shop products.');
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShopProducts();
  }, [fetchShopProducts]);

  const openProductDetails = (product: RiderProduct) => {
    setSelectedProduct(product);
    setOrderQty(1);
    setProductDetailOpen(true);
  };

  const handleAddToCart = async (product: RiderProduct) => {
    if (cartWriteLock.current || !catalogCheckoutAllowed(product)) return;
    cartWriteLock.current = true; setCartBusy(true);
    try {
      const session = await supabase.auth.getSession();
      if (!session.data.session) throw new Error('Sign in again.');
      const { error } = await supabase.from('cart_items').insert({
        rider_id: profile.id,
        product_id: product.id,
        quantity: 1
      });
      if (error) throw error;
      setCartNotice(`${product.name} added to cart.`);
    } catch (e: unknown) {
      setCartNotice(errorMessage(e, 'Could not update cart.'));
    } finally {
      cartWriteLock.current = false; setCartBusy(false);
    }
  };

  return (
    <div className="relative mx-auto max-w-5xl">
      <div className={productDetailOpen ? 'hidden' : 'space-y-6 p-6'}>
      <div className="flex items-center gap-3 mb-6">
        <ShoppingCart className="text-blue-600" size={28} />
        <h1 className="text-3xl font-bold text-slate-900">Shop Marketplace</h1>
      </div>
      {cartNotice && <p role="status" className="rounded-xl bg-blue-50 p-3 text-sm">{cartNotice}</p>}
      {productsLoading ? (
        <div className="py-12 text-center text-sm text-slate-500"><Loader2 size={24} className="animate-spin mx-auto mb-2" /> Loading products…</div>
      ) : productsError ? (
        <div className="p-4 bg-red-50 text-red-800 text-sm rounded-xl">{productsError}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map(p => {
            const chatUrl = productWhatsAppUrl(p);
            return (
            <div key={p.id} className="mm-shop-product-card overflow-hidden flex flex-col">
              <ProductGallery product={p} onOpen={() => openProductDetails(p)} />
              <div className="p-5 flex-1 flex flex-col justify-between">
                <div>
                  <button type="button" onClick={() => openProductDetails(p)} className="text-left font-bold text-base text-slate-900 underline-offset-4 hover:underline">{p.name}</button>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{p.description}</p>
                </div>
                <div className="mt-4 pt-3">
                  <span className="text-lg font-black text-[#087b5a] block mb-3">{catalogMoney(p.price, p.currency ?? 'SLE')}</span>
                  <div className={`mm-shop-card-actions grid ${chatUrl ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
                    <button
                      disabled={cartBusy || !catalogCheckoutAllowed(p)}
                      onClick={() => handleAddToCart(p)}
                      className="mm-shop-product-action bg-white text-slate-700 text-[11px] font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5"
                    >
                      <ShoppingCart size={14} /> Add to Cart
                    </button>
                    <button
                      disabled={!catalogCheckoutAllowed(p)}
                      onClick={() => openProductDetails(p)}
                      className="mm-shop-product-action mm-shop-order-action text-white text-[11px] font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5"
                    >
                      <ArrowRight size={14} /> Order
                    </button>
                    {chatUrl && <a href={chatUrl} target="_blank" rel="noopener noreferrer" aria-label={`Chat with the merchant about ${p.name} on WhatsApp`} className="mm-shop-product-action mm-shop-whatsapp-action text-[11px] font-bold py-2.5 rounded-xl flex items-center justify-center gap-1"><MessageCircle size={14}/>WhatsApp</a>}
                  </div>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}

      </div>
      {productDetailOpen && selectedProduct && (
        <main className="mm-shop-detail mx-auto max-w-3xl px-4 pb-4 pt-2 sm:px-6" aria-label={`Product details for ${selectedProduct.name}`}>
          <header className="mb-4 flex items-center gap-3">
            <button type="button" onClick={() => setProductDetailOpen(false)} aria-label="Back to all products" title="Back to all products" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white bg-[#edf4f2] text-slate-700 shadow-[5px_5px_12px_rgba(22,56,72,.09),-5px_-5px_12px_rgba(255,255,255,.95)]">
              <ArrowLeft size={19}/>
            </button>
            <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-700">MatMove Marketplace</p><p className="truncate text-sm font-bold text-slate-700">Product details</p></div>
          </header>
          <div className="mm-shop-detail-gallery">
            <ProductGallery product={selectedProduct} size="detail"/>
          </div>
          <section className="mt-5 rounded-[1.7rem] border border-white bg-gradient-to-br from-[#f7fbfa] to-[#eaf1f0] p-5 shadow-[8px_8px_20px_rgba(37,68,83,.075),-7px_-7px_18px_rgba(255,255,255,.92)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[.14em] text-emerald-700">Product</p><h1 className="mt-1 break-words text-2xl font-black tracking-tight text-slate-950">{selectedProduct.name}</h1></div>
              <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${selectedProduct.is_available === false ? 'bg-slate-200 text-slate-600' : 'bg-emerald-100 text-emerald-800'}`}>{selectedProduct.is_available === false ? 'Sold out' : 'Available'}</span>
            </div>
            <p className="mt-3 text-2xl font-black text-emerald-800">{catalogMoney(selectedProduct.price, selectedProduct.currency ?? 'SLE')}</p>
            <div className="my-4 h-px bg-slate-200/80"/>
            <h2 className="text-sm font-extrabold text-slate-900">About this product</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{selectedProduct.description?.trim() || 'The merchant has not added a product description yet.'}</p>
            <p className="mt-4 text-xs leading-5 text-slate-500">Product photos are supplied by the merchant. Availability and wallet checkout are checked again when you place your order.</p>
          </section>
          {cartNotice && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{cartNotice}</p>}
          <div className={`mm-shop-detail-actions mt-4 grid gap-2 ${productWhatsAppUrl(selectedProduct) ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <button type="button" disabled={cartBusy || !catalogCheckoutAllowed(selectedProduct)} onClick={() => void handleAddToCart(selectedProduct)} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-white bg-[#edf4f2] px-3 text-sm font-bold text-slate-800 shadow-[5px_5px_12px_rgba(22,56,72,.07),-5px_-5px_12px_rgba(255,255,255,.92)] disabled:opacity-45">
              <ShoppingCart size={17}/>{cartBusy ? 'Adding…' : 'Add to cart'}
            </button>
            <button type="button" disabled={!catalogCheckoutAllowed(selectedProduct)} onClick={() => { setOrderQty(1); setOrderModalOpen(true); }} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-700 to-sky-700 px-3 text-xs font-bold text-white shadow-lg shadow-emerald-900/15 disabled:opacity-45">
              <ArrowRight size={17}/>Order now
            </button>
            {productWhatsAppUrl(selectedProduct) && <a href={productWhatsAppUrl(selectedProduct)} target="_blank" rel="noopener noreferrer" aria-label={`Chat with the merchant about ${selectedProduct.name} on WhatsApp`} className="mm-shop-whatsapp-action flex min-h-12 items-center justify-center gap-2 rounded-2xl px-2 text-xs font-bold"><MessageCircle size={17}/>Chat</a>}
          </div>
        </main>
      )}
      <dialog ref={checkoutDialog} onClose={() => setOrderModalOpen(false)} className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-2xl border-0 bg-white p-5 shadow-2xl backdrop:bg-slate-950/60">
        <div className="flex items-center justify-between gap-3 mb-4"><h2 className="text-xl font-bold">{selectedProduct?.name || 'Order Checkout'}</h2><button type="button" className="text-slate-400" onClick={() => setOrderModalOpen(false)}><X size={20} /></button></div>
        {selectedProduct && (
          <label className="block text-xs font-bold text-slate-700 mb-3">
            Quantity
            <input type="number" min="1" max="100" value={orderQty} onChange={e => setOrderQty(Math.max(1, Number(e.target.value) || 1))} className="mt-1 w-full border rounded-xl p-2.5 text-sm" />
          </label>
        )}
        <MerchantCheckout userId={profile?.id} items={selectedProduct ? [{ productId: selectedProduct.id, quantity: orderQty }] : []} initialPhone={profile?.phone || profile?.phone_number || ''} />
      </dialog>
    </div>
  );
}

function RiderTrips({ profile, onResume }: { profile: RiderProfile; onResume?: (bookingId: string) => void }) {
  return <TripHistory userId={profile.id} role="rider" accountLabel={profile?.full_name || 'Rider'} accountEmail={profile?.email || undefined} onResume={onResume} />;
}

function PolicyModal({ onAccept }: { onAccept: () => void }) {
  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="bg-slate-900 p-6 text-white shrink-0">
          <h2 className="text-xl font-bold">MatMove Safety & Compliance Policy</h2>
          <p className="text-xs text-slate-400 mt-1">Sierra Leone Road Safety Authority (SLRSA) Guidelines</p>
        </div>
        <div className="p-6 overflow-y-auto flex-1 text-sm text-slate-600 space-y-4">
          <p><strong>1. Compliance with SLRSA:</strong> All users must strictly adhere to road traffic regulations set forth by SLRSA.</p>
          <p><strong>2. Liability:</strong> MatMove operates as a technology platform connecting users and is not liable for traffic accidents or road delays.</p>
          <p><strong>3. Vehicle Safety:</strong> All vehicles must be inspected, insured, and licensed.</p>
        </div>
        <div className="p-4 border-t bg-slate-50 shrink-0">
          <button onClick={onAccept} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-xl transition shadow-md">
            I Accept & Agree
          </button>
        </div>
      </div>
    </div>
  );
}