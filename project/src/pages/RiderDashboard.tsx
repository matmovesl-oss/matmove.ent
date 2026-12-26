import ActiveTripMap from '@/components/ActiveTripMap';
import VehicleArtwork, { resolveVehicleKind } from '@/components/VehicleArtwork';
import { useVehicleSelection } from '@/lib/useVehicleSelection';
import '@/components/VehicleSelection.css';
import { CashMonimeSuccess } from '@/components/CashMonimeSuccess';
import { ProductGallery, catalogMoney, catalogCheckoutAllowed, catalogPhotos } from '@/components/ProductCatalog';
import { MERCHANT_BUSINESS_CATEGORIES } from '@/lib/merchantBusinessCategories';
import FareNegotiation from '@/components/FareNegotiation';
import { useCustomerActiveRide } from '@/lib/useRideNegotiation';
import WalletCardsView from '@/components/WalletCards';
import TransferRecipientPicker, { type VerifiedRecipient } from '@/components/TransferRecipientPicker';
import TransactionHistory from '@/components/TransactionHistory';
import MerchantCheckout from '@/components/MerchantCheckout';
import type { MerchantPayment } from '@/services/merchantPaymentService';
import TripHistory from '@/components/TripHistory';
import CashPaymentReview from '@/components/CashPaymentReview';
import PayoutPanel from '@/components/PayoutPanel';
import ReceiveMoneyPanel from '@/components/ReceiveMoneyPanel';
import { RideLocationPicker, TripLocations } from '@/components/RideLocationPicker';
import { WalletTopUp } from '@/components/WalletTopUp';
import { TransactionModal } from '@/components/TransactionModal';
import { useWalletAccess } from '@/lib/useWalletAccess';
import { walletFetch } from '@/lib/apiFetch';
import { updateRide } from '@/services/rideService';
import { useTripRequest } from '@/lib/useTripRequest';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { Link } from 'react-router-dom';
import {
  Car, Package, CalendarClock, Plus, Minus, ArrowRight,
  X, ArrowLeft, Smartphone, ArrowDownLeft, ArrowUpRight, Users, ShoppingCart,
  Check, Clock, MessageCircle, Trash2, Banknote, Search, Store, MapPin
} from 'lucide-react';

type RiderProfile = {
  id: string;
  role?: string | null;
  city?: string | null;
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
  merchant_id?: string | null; image_url?: string | null; image_paths?: string[] | null; is_available?: boolean | null;
  category?: string | null; subcategory?: string | null; subcategory_other?: string | null;
  [key: string]: unknown;
};
type ShopCoordinates = { latitude: number; longitude: number };
type RiderStorefront = {
  merchant_id: string; slug: string; display_name: string;
  description?: string | null; location_label?: string | null;
  latitude?: number | null; longitude?: number | null;
  delivery_enabled?: boolean | null; delivery_radius_km?: number | string | null;
};
function shopDistanceKm(from: ShopCoordinates, to: ShopCoordinates): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude))
    * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(Math.min(1, a)), Math.sqrt(Math.max(0, 1 - a)));
}
type RiderCartItem = { id: string; rider_id: string; product_id: string; quantity: number; product: RiderProduct | null };
type RawRiderCartRow = { id: string; rider_id: string; product_id: string; quantity: number; product: RiderProduct | RiderProduct[] | null };
type RiderDashboardProps = {
  profile: RiderProfile; wallet?: WalletRecord | null; activeSection?: string;
  initialServiceType?: 'ride' | 'delivery' | 'scheduled';
  onBack?: () => void; onCashReviewChange?: (open: boolean) => void; resumeTripId?: string | null;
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

function RiderMain({ profile, wallet, activeSection, onBack, onCashReviewChange, resumeTripId, onOpenTrips, initialServiceType }: RiderDashboardProps) {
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
  const [selectedTx, setSelectedTx] = useState<Record<string, unknown> | null>(null);
  const [cashReviewOpen, setCashReviewOpen] = useState(false);
  const walletTransactionsRef = useRef<HTMLDivElement>(null);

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
  const { vehicleType, selectVehicleType, queuedOffline: vehicleChoiceQueuedOffline } = useVehicleSelection(profile?.id || 'guest', requestedVehicleType);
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
  const [transferRecipientDetails, setTransferRecipientDetails] = useState<VerifiedRecipient | null>(null);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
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

    // Wallet row updates are immediate; the 30-second poll is a recovery path.
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);

    const channel = supabase
      .channel('rider-wallet-balance:' + profile.id)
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
  }, [profile?.id, fetchLiveBalance]);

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
      if (result.pending === true) {
        setRideNotice('Payment is still being verified. Keep this trip open; do not repeat the payment.');
        setActiveBooking({ ...activeBooking, ...(result.booking || {}) });
        await fetchLiveBalance();
        return;
      }
      if (result.success !== true || result.pending !== false || result.payment?.settled !== true) {
        throw new Error('Driver credit is not confirmed.');
      }
      const driverLeg = result.payment?.transfers?.find((leg: { kind?: string; transferId?: string }) => leg.kind === 'driver');
      setRideNotice(`Driver credited SLE ${Number(result.payment.driverEarnings).toFixed(2)}. Receipt: ${driverLeg?.transferId || 'Settled'}.`);
      setActiveBooking(null);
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
    setTransferRecipientDetails(null);
    setTransferConfirmOpen(false);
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
        setTransferRecipientDetails(null);
        setTransferConfirmOpen(false);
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
      createUsd={handleCreateUsdWallet}
      creatingUsd={isCreatingUsd}
      isFrozen={isFrozen}
      isApproved={isApproved}
      canAddMoney={networkOnline && canLoad && hasSleAccount && !isSettingUpWallet}
      canSendMoney={networkOnline && canSend && hasSleAccount}
      canWithdraw={networkOnline && canSend && hasSleAccount}
      onAddMoney={() => setIsLoadModalOpen(true)}
      onSendMoney={() => setIsTransferModalOpen(true)}
      onWithdraw={() => setIsPayoutModalOpen(true)}
      onGetPaid={() => setIsGetPaidOpen(true)}
    />
  );

  return (
    <div className="flex-1 bg-slate-50 min-h-screen">
      <CashMonimeSuccess open={cashSuccessOpen} onClose={() => setCashSuccessOpen(false)} />
      <header className={`mm-role-header sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur ${activeSection === 'wallet' || activeSection === 'home' || activeSection === 'ride' ? 'hidden' : ''}`}>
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
        {activeSection === 'home' && hasUnfinishedBookings && !activeBooking && !hasCashReviewCases && (
          <section className="mx-3 mb-3 rounded-2xl border border-blue-200 bg-blue-50 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-blue-950">You have an unfinished request</h2>
                <p className="mt-1 text-xs leading-5 text-blue-900">Open Trips to review the original request and continue from its saved status.</p>
              </div>
              <button type="button" onClick={() => onOpenTrips?.()} className="min-h-10 shrink-0 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white">Open Trips</button>
            </div>
          </section>
        )}
      </div>
      <div className="mx-auto max-w-7xl space-y-4 px-0 pb-8 sm:px-4">
        {(activeSection === 'home' || activeSection === 'ride' || !activeSection) && (
          <div className={activeSection === 'ride' ? "relative h-[100dvh] min-h-[100dvh] min-w-0 overflow-hidden" : "relative flex min-h-[100dvh] min-w-0 flex-col gap-0 overflow-visible"}>
            {(activeBooking || (pickupCoords && destinationCoords && !routeEditing)) && <div id="mm-ride-booking-sheet" data-snap-state={bookingSheetSnap} className={`mm-ride-booking-sheet fixed inset-x-0 ${activeSection === 'ride' ? 'bottom-0' : 'bottom-[calc(76px+env(safe-area-inset-bottom))]'} z-40 mx-auto w-full max-w-5xl min-h-[148px] max-h-[min(66dvh,700px)] overscroll-contain overflow-y-auto rounded-t-[2rem] bg-white/92 px-4 pb-5 pt-3 shadow-[0_-18px_50px_rgba(15,23,42,0.2)] backdrop-blur-2xl space-y-4 sm:px-6`} style={{height:bookingSheetDragging?'clamp(148px,calc('+sheetDragStartHeight.current+'px - '+bookingSheetDragDelta+'px),min(66dvh,700px))':bookingSheetSnap==='expanded'?'min(66dvh,700px)':bookingSheetSnap==='half'?'min(38dvh,390px)':'148px',transition:bookingSheetDragging?'none':'height 260ms cubic-bezier(.22,1,.36,1)',willChange:'height'}}>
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
                    <div><div className="mb-2 flex items-center justify-between"><span className="text-xs font-extrabold text-slate-800">Choose your vehicle</span><span className="text-[10px] font-semibold text-slate-500">{vehicleChoiceQueuedOffline ? 'Saved offline' : 'Tap to select'}</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(['keke', 'bike', 'car', 'van'] as const).map(v => {
                        const label = v === 'bike' ? 'BIKE' : v === 'keke' ? 'KEKE' : v === 'car' ? 'CAR' : 'VAN';
                        const selected = vehicleType === v;
                        const detail = v==='keke'?'City three-wheeler':v==='bike'?'Quick solo ride':v==='car'?'Comfort ride':'Extra space';
                        return (
                          <button key={v} type="button" onClick={() => selectVehicleType(v)} aria-label={`Choose ${label}`} aria-pressed={selected}
                            className={`mm-ride-vehicle-choice group relative flex min-h-[142px] min-w-0 flex-col items-center justify-between overflow-hidden rounded-2xl px-2 py-2.5 text-center transition duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 ${selected ? 'is-selected' : ''}`}>
                            <span className={`mm-ride-vehicle-visual ${selected ? 'is-selected' : ''}`}>
                              <VehicleArtwork type={v} variant="compact" className="mm-ride-vehicle-image h-full w-full"/>
                              {selected&&<span className="mm-ride-vehicle-selected absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-white shadow-sm"><Check size={12} strokeWidth={3}/></span>}
                            </span>
                            <span className="mm-ride-vehicle-name mt-1 block">{label}</span>
                            <span className="mm-ride-vehicle-detail block">{detail}</span>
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
                        {!cashConfigLoading && !cashEnabled ? (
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
                    {isRequesting || tripRequest.working ? 'Submitting request…' : tripRequest.retained ? 'Check Original Request' : 'Confirm Request'}
                  </button>
                </>
              ) : (
                <div className="text-center py-6">
                  {activeBooking && (activeBooking.status === 'accepted' || activeBooking.status === 'in_progress') ? (
                    <>
                      <VehicleArtwork
                        type={resolveVehicleKind(activeBooking.matmove_confirmed_vehicle_type||activeBooking.driver?.vehicle_type||activeBooking.vehicle_type||'car')}
                        variant="compact" animate={false} alt="Assigned vehicle"
                        className="mx-auto mb-3 h-16 w-40"
                      />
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
                          {isRequesting ? 'Confirming…' : activeBooking.payment_method === 'cash' ? (activeBooking.cashPayment?.riderCashConfirmed ? 'Cash handover confirmed' : 'Confirm Cash Handed to Driver') : 'Confirm Arrival & Release Driver Payment'}
                        </button>
                      )}
                    </>
                  ) : activeBooking ? (
                    <>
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
                <ActiveTripMap key={activeBooking.id} userId={profile?.id} bookingId={activeBooking.id} vehicleType={activeBooking.matmove_confirmed_vehicle_type || activeBooking.driver?.vehicle_type || activeBooking.vehicle_type} />
              ) : (
                <RideLocationPicker
                  layout="map-first"
                  key={profile?.id || 'location-picker'}
                  userId={profile?.id}
                  vehicleType={vehicleType}
                  onBack={onBack}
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
          cashReviewOpen ? (
            <CashPaymentReview userId={profile.id} role="rider" onBack={() => { setCashReviewOpen(false); onCashReviewChange?.(false); }} />
          ) : (
            <div className="w-full space-y-6">
              <h2 className="text-2xl font-bold text-slate-900 mb-4 px-2">My Wallets</h2>
              <button type="button" onClick={() => { setCashReviewOpen(true); onCashReviewChange?.(true); }} className="mx-2 flex min-h-[76px] w-[calc(100%-1rem)] items-center gap-3 rounded-2xl border border-amber-200 bg-white p-4 text-left shadow-sm transition hover:bg-amber-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-800"><Banknote size={21}/></span>
                <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold text-slate-950">Cash payment review</strong><small className="mt-1 block text-xs text-slate-500">{hasCashReviewCases ? 'You have a cash-payment case that needs attention.' : 'Review the status of any cash-payment case.'}</small></span>
                <span className={hasCashReviewCases ? "shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-extrabold text-amber-900" : "shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800"}>{hasCashReviewCases ? 'Review needed' : 'All clear'}</span>
                <ArrowRight size={17} className="shrink-0 text-slate-400"/>
              </button>
              {WalletCards}
              <div id="mm-wallet-transactions" ref={walletTransactionsRef} className="mm-wallet-transaction-anchor">
                <TransactionHistory transactions={transactions} onSelect={setSelectedTx} />
              </div>
            </div>
          )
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
                disabled={isProcessingTransfer || transferConfirmOpen}
                onChange={e => { setTransferCurrency(e.target.value as 'SLE' | 'USD'); setTransferRecipient(''); setTransferRecipientDetails(null); setTransferConfirmOpen(false); setTransferError(''); setTransferNotice(''); }}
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
                disabled={isProcessingTransfer || transferConfirmOpen}
                onChange={e => setTransferAmount(e.target.value)}
                className="w-full border p-4 rounded-xl font-bold text-xl outline-none focus:border-purple-500"
              />
              <TransferRecipientPicker key={transferCurrency} currency={transferCurrency} disabled={isProcessingTransfer || transferConfirmOpen} online={networkOnline} onVerified={recipient => { setTransferRecipient(recipient?.accountId || ''); setTransferRecipientDetails(recipient); }} />
            </div>

            <button
              onClick={() => setTransferConfirmOpen(true)}
              disabled={!networkOnline || !canSend || !hasSleAccount || isProcessingTransfer || transferConfirmOpen || !transferAmount || Number(transferAmount) <= 0 || !transferRecipientDetails?.verified}
              className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold p-4 rounded-xl flex justify-center items-center gap-2 transition disabled:opacity-50"
            >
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
                  <button type="button" disabled={isProcessingTransfer} onClick={executeTransfer} className="min-h-11 rounded-xl bg-emerald-800 px-3 text-sm font-bold text-white">{isProcessingTransfer ? 'Sending…' : 'Confirm & Transfer'}</button>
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

function RiderShop({ profile }: { profile: RiderProfile }) {
  const [products, setProducts] = useState<RiderProduct[]>([]);
  const [storefronts, setStorefronts] = useState<RiderStorefront[]>([]);
  const [storefrontsByMerchant, setStorefrontsByMerchant] = useState<Record<string, RiderStorefront>>({});
  const [shopSearch, setShopSearch] = useState('');
  const [selectedShopCategory, setSelectedShopCategory] = useState('');
  const [customerCoordinates, setCustomerCoordinates] = useState<ShopCoordinates | null>(null);
  const [shopLocationState, setShopLocationState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [shopLocationNotice, setShopLocationNotice] = useState('');
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<RiderProduct | null>(null);
  const [productDetailOpen, setProductDetailOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [orderQty, setOrderQty] = useState(1);
  const [checkoutTitle, setCheckoutTitle] = useState('Order checkout');
  const [checkoutItems, setCheckoutItems] = useState<{ productId: string; quantity: number }[]>([]);
  const checkoutDialog = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = checkoutDialog.current;
    if (orderModalOpen && dialog && !dialog.open) dialog.showModal();
    else if (!orderModalOpen && dialog?.open) dialog.close();
  }, [orderModalOpen]);

  const [cartItems, setCartItems] = useState<RiderCartItem[]>([]);
  const [cartLoading, setCartLoading] = useState(true);
  const [cartError, setCartError] = useState('');
  const [cartMutationId, setCartMutationId] = useState<string | null>(null);
  const cartMutationLock = useRef(false);
  const cartFetchGeneration = useRef(0);
  const cartWriteLock = useRef(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartNotice, setCartNotice] = useState('');
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState('');

  const fetchCart = useCallback(async (): Promise<RiderCartItem[] | null> => {
    const generation = ++cartFetchGeneration.current;
    setCartLoading(true);
    setCartError('');
    try {
      const session = await supabase.auth.getSession();
      if (session.error || session.data.session?.user.id !== profile.id) {
        throw new Error('Your sign-in changed. Reopen the Shop.');
      }
      const result = await supabase.from('cart_items')
        .select('id,rider_id,product_id,quantity,created_at,product:products!cart_items_product_id_fkey(id,name,price,currency,description,image_url,image_paths,is_available,deleted_at,merchant_id,whatsapp_number,category,subcategory,subcategory_other)')
        .eq('rider_id', profile.id)
        .order('created_at', { ascending: false });
      if (result.error) throw result.error;
      const rawRows = result.data as unknown;
      if (!Array.isArray(rawRows) || rawRows.some((entry: unknown) => {
        if (!entry || typeof entry !== 'object') return true;
        const row = entry as Partial<RawRiderCartRow>;
        return row.rider_id !== profile.id || typeof row.id !== 'string' ||
          typeof row.product_id !== 'string' || typeof row.quantity !== 'number' ||
          !Number.isInteger(row.quantity) || row.quantity < 1;
      })) {
        throw new Error('Your cart could not be verified. Refresh before changing it.');
      }
      const normalized: RiderCartItem[] = (rawRows as RawRiderCartRow[]).map(row => ({
        id: row.id,
        rider_id: row.rider_id,
        product_id: row.product_id,
        quantity: row.quantity,
        product: Array.isArray(row.product) ? (row.product[0] || null) : (row.product || null),
      }));
      if (generation === cartFetchGeneration.current) setCartItems(normalized);
      return normalized;
    } catch (error: unknown) {
      if (generation === cartFetchGeneration.current) {
        setCartError(errorMessage(error, 'Your cart could not be loaded.'));
      }
      return null;
    } finally {
      if (generation === cartFetchGeneration.current) setCartLoading(false);
    }
  }, [profile.id]);

  useEffect(() => {
    void fetchCart();
    const cartFetchGenerationRef = cartFetchGeneration;
    let live = true;
    const channel = supabase.channel('rider-shop-cart-' + profile.id)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'cart_items', filter: 'rider_id=eq.' + profile.id
      }, () => { if (live) void fetchCart(); })
      .subscribe();
    return () => {
      live = false;
      cartFetchGenerationRef.current++;
      void supabase.removeChannel(channel);
    };
  }, [fetchCart, profile.id]);

  useEffect(() => {
    if (!cartOpen && !productDetailOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [cartOpen, productDetailOpen]);

  const cartProductIds = new Set(cartItems.map(item => item.product_id));
  const cartItemCount = cartItems.reduce((count, item) => count + item.quantity, 0);
  const cartSubtotalMinor = cartItems.reduce((total, item) => {
    if (!item.product || item.product.deleted_at || !catalogCheckoutAllowed(item.product)) return total;
    const price = Number(item.product.price);
    return Number.isFinite(price) && price > 0 ? total + Math.round(price * 100) * item.quantity : total;
  }, 0);
  const cartGroups = Object.values(cartItems.reduce<Record<string, RiderCartItem[]>>((groups, item) => {
    const key = item.product?.merchant_id || 'unavailable:' + item.id;
    (groups[key] ||= []).push(item);
    return groups;
  }, {}));

  const fetchShopProducts = useCallback(async () => {
    setProductsLoading(true); setProductsError('');
    try {
      const result = await supabase.from('products').select('*').eq('is_available', true).is('deleted_at', null).order('created_at', { ascending: false });
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('The product catalog could not be verified.');
      setProducts(result.data);
      // Storefront metadata is optional: a storefront lookup must never hide a working product catalogue.
      const storefrontResult = await supabase.from('merchant_storefronts')
        .select('merchant_id,slug,display_name,description,location_label,latitude,longitude,delivery_enabled,delivery_radius_km')
        .eq('is_published', true)
        .order('display_name', { ascending: true });
      if (!storefrontResult.error && Array.isArray(storefrontResult.data)) {
        const next: Record<string, RiderStorefront> = {};
        const published = (storefrontResult.data as RiderStorefront[]).filter(storefront =>
          storefront?.merchant_id && storefront.slug && storefront.display_name
        );
        for (const storefront of published) next[storefront.merchant_id] = storefront;
        setStorefronts(published);
        setStorefrontsByMerchant(next);
      } else {
        setStorefronts([]);
        setStorefrontsByMerchant({});
      }
    } catch (error: unknown) {
      setProductsError(errorMessage(error, 'Could not load shop products.'));
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShopProducts();
  }, [fetchShopProducts]);

  const requestShopLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setShopLocationState('error');
      setShopLocationNotice('This browser does not provide location access. You can still browse using your saved city.');
      return;
    }
    setShopLocationState('loading');
    setShopLocationNotice('');
    navigator.geolocation.getCurrentPosition(
      position => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
          || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
          setShopLocationState('error');
          setShopLocationNotice('Your device returned an invalid location. You can still browse using your saved city.');
          return;
        }
        setCustomerCoordinates({ latitude, longitude });
        setShopLocationState('ready');
        setShopLocationNotice('Nearby sorting is active for this Shop visit. Your device location is not saved.');
      },
      () => {
        setShopLocationState('error');
        setShopLocationNotice('Location access was unavailable. You can still browse using your saved city.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }, []);

  const customerArea = typeof profile.city === 'string' ? profile.city.trim() : '';
  const normalizedArea = normalizeShopText(customerArea);
  const normalizedQuery = normalizeShopText(shopSearch);
  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of products) {
      if (product.category && Object.prototype.hasOwnProperty.call(MERCHANT_BUSINESS_CATEGORIES, product.category)) {
        counts.set(product.category, (counts.get(product.category) || 0) + 1);
      }
    }
    return Object.keys(MERCHANT_BUSINESS_CATEGORIES)
      .map(category => ({ category, count: counts.get(category) || 0 }));
  }, [products]);

  const matchesArea = useCallback((storefront: RiderStorefront | undefined) => {
    const location = normalizeShopText(storefront?.location_label);
    return !!normalizedArea && !!location && (location.includes(normalizedArea) || normalizedArea.includes(location));
  }, [normalizedArea]);

  const storefrontDistance = useCallback((storefront: RiderStorefront | undefined) => {
    if (!customerCoordinates || !storefront
      || typeof storefront.latitude !== 'number' || typeof storefront.longitude !== 'number'
      || !Number.isFinite(storefront.latitude) || !Number.isFinite(storefront.longitude)
      || storefront.latitude < -90 || storefront.latitude > 90
      || storefront.longitude < -180 || storefront.longitude > 180) return null;
    return shopDistanceKm(customerCoordinates, {
      latitude: storefront.latitude,
      longitude: storefront.longitude,
    });
  }, [customerCoordinates]);

  const isDeliveryInRange = useCallback((storefront: RiderStorefront | undefined) => {
    if (!customerCoordinates || storefront?.delivery_enabled !== true) return false;
    const distance = storefrontDistance(storefront);
    const radius = Number(storefront.delivery_radius_km);
    return distance !== null && Number.isFinite(radius) && radius >= 0.5 && distance <= radius;
  }, [customerCoordinates, storefrontDistance]);

  const compareStorefronts = useCallback((left: RiderStorefront | undefined, right: RiderStorefront | undefined) => {
    const rank = (storefront: RiderStorefront | undefined) => {
      if (!customerCoordinates) return matchesArea(storefront) ? 0 : 1;
      if (isDeliveryInRange(storefront)) return 0;
      const distance = storefrontDistance(storefront);
      if (distance !== null && distance <= 10) return 1;
      if (matchesArea(storefront)) return 2;
      return distance !== null ? 3 : 4;
    };
    const leftRank = rank(left), rightRank = rank(right);
    if (leftRank !== rightRank) return leftRank - rightRank;
    const leftDistance = storefrontDistance(left);
    const rightDistance = storefrontDistance(right);
    if (leftDistance !== null && rightDistance !== null && Math.abs(leftDistance - rightDistance) > 0.01) {
      return leftDistance - rightDistance;
    }
    return String(left?.display_name || '').localeCompare(String(right?.display_name || ''));
  }, [customerCoordinates, isDeliveryInRange, matchesArea, storefrontDistance]);

  const deliveryLabelForStorefront = useCallback((storefront: RiderStorefront) => {
    if (storefront.delivery_enabled !== true) return 'Delivery not enabled';
    const radius = Number(storefront.delivery_radius_km);
    const distance = storefrontDistance(storefront);
    if (customerCoordinates && distance !== null) {
      if (isDeliveryInRange(storefront)) return 'Within delivery area · ' + distance.toFixed(1) + ' km away';
      return 'Outside delivery radius · ' + distance.toFixed(1) + ' km away';
    }
    return Number.isFinite(radius) ? 'Delivery radius · ' + radius.toFixed(1) + ' km' : 'Delivery available';
  }, [customerCoordinates, isDeliveryInRange, storefrontDistance]);

  const visibleProducts = useMemo(() => {
    const filtered = products.filter(product => {
      if (selectedShopCategory && product.category !== selectedShopCategory) return false;
      if (!normalizedQuery) return true;
      const storefront = product.merchant_id ? storefrontsByMerchant[product.merchant_id] : undefined;
      const searchable = [
        product.name, product.description, product.category, product.subcategory,
        product.subcategory_other, storefront?.display_name, storefront?.description,
        storefront?.location_label,
      ].map(normalizeShopText).join(' ');
      return searchable.includes(normalizedQuery);
    });
    return [...filtered].sort((left, right) => {
      const leftStore = left.merchant_id ? storefrontsByMerchant[left.merchant_id] : undefined;
      const rightStore = right.merchant_id ? storefrontsByMerchant[right.merchant_id] : undefined;
      return compareStorefronts(leftStore, rightStore);
    });
  }, [products, selectedShopCategory, normalizedQuery, storefrontsByMerchant, compareStorefronts]);

  const visibleMerchants = storefronts.filter(storefront => {
    const merchantProducts = products.filter(product => product.merchant_id === storefront.merchant_id);
    if (selectedShopCategory && !merchantProducts.some(product => product.category === selectedShopCategory)) return false;
    if (!normalizedQuery) return true;
    const merchantText = [storefront.display_name, storefront.description, storefront.location_label].map(normalizeShopText).join(' ');
    return merchantText.includes(normalizedQuery) || merchantProducts.some(product =>
      [product.name, product.description, product.category, product.subcategory, product.subcategory_other]
        .map(normalizeShopText).join(' ').includes(normalizedQuery)
    );
  }).sort(compareStorefronts);

  const openProductDetails = (product: RiderProduct) => {
    setSelectedProduct(product);
    setOrderQty(1);
    setProductDetailOpen(true);
  };

  const handleAddToCart = async (product: RiderProduct) => {
    if (cartWriteLock.current || !catalogCheckoutAllowed(product)) return;
    if (cartProductIds.has(product.id)) {
      setCartNotice(product.name + ' is already in your cart.');
      return;
    }
    cartWriteLock.current = true;
    setCartBusy(true);
    setCartNotice('');
    try {
      const session = await supabase.auth.getSession();
      if (session.error || session.data.session?.user.id !== profile.id) throw new Error('Sign in again.');
      const { error } = await supabase.from('cart_items').insert({
        rider_id: profile.id,
        product_id: product.id,
        quantity: 1,
      });
      if (error?.code === '23505') {
        await fetchCart();
        setCartNotice(product.name + ' is already in your cart.');
        return;
      }
      if (error) throw error;
      const refreshed = await fetchCart();
      if (!refreshed) throw new Error('The item was added, but the cart could not be refreshed. Reopen the cart before continuing.');
      setCartNotice(product.name + ' added to your cart.');
    } catch (error: unknown) {
      setCartNotice(errorMessage(error, 'Could not update your cart.'));
    } finally {
      cartWriteLock.current = false;
      setCartBusy(false);
    }
  };

  const changeCartQuantity = async (item: RiderCartItem, quantity: number) => {
    if (cartMutationLock.current || quantity < 1 || quantity > 100) return;
    cartMutationLock.current = true;
    setCartMutationId(item.id);
    setCartNotice('');
    try {
      const session = await supabase.auth.getSession();
      if (session.error || session.data.session?.user.id !== profile.id) throw new Error('Sign in again.');
      const result = await supabase.from('cart_items').update({ quantity })
        .eq('id', item.id).eq('rider_id', profile.id).select('id,quantity').maybeSingle();
      if (result.error) throw result.error;
      if (result.data?.id !== item.id || result.data.quantity !== quantity) {
        throw new Error('The quantity change was not confirmed. Refresh your cart.');
      }
      const refreshed = await fetchCart();
      if (!refreshed) throw new Error('The quantity changed, but the cart could not be refreshed.');
    } catch (error: unknown) {
      setCartNotice(errorMessage(error, 'Could not update the quantity.'));
    } finally {
      cartMutationLock.current = false;
      setCartMutationId(null);
    }
  };

  const removeCartItem = async (item: RiderCartItem) => {
    if (cartMutationLock.current) return;
    cartMutationLock.current = true;
    setCartMutationId(item.id);
    setCartNotice('');
    try {
      const session = await supabase.auth.getSession();
      if (session.error || session.data.session?.user.id !== profile.id) throw new Error('Sign in again.');
      const result = await supabase.from('cart_items').delete()
        .eq('id', item.id).eq('rider_id', profile.id).select('id').maybeSingle();
      if (result.error) throw result.error;
      const refreshed = await fetchCart();
      if (!refreshed) throw new Error('The cart item was removed, but your cart could not be refreshed.');
      setCartNotice('Item removed from your cart.');
    } catch (error: unknown) {
      setCartNotice(errorMessage(error, 'Could not remove this item.'));
    } finally {
      cartMutationLock.current = false;
      setCartMutationId(null);
    }
  };

  const openProductOrder = (product: RiderProduct) => {
    setSelectedProduct(product);
    setCheckoutTitle(product.name);
    setCheckoutItems([{ productId: product.id, quantity: 1 }]);

    setOrderQty(1);
    setOrderModalOpen(true);
  };

  const openMerchantCartOrder = (group: RiderCartItem[]) => {
    const orderable = group.filter(item => item.product && !item.product.deleted_at && catalogCheckoutAllowed(item.product));
    if (!orderable.length) return;
    setSelectedProduct(null);
    setCheckoutTitle('Review merchant order');
    setCheckoutItems(orderable.map(item => ({ productId: item.product_id, quantity: item.quantity })));

    setOrderQty(1);
    setOrderModalOpen(true);
  };

  const handleCheckoutPaid = async (payment: MerchantPayment) => {
    const paidProductIds = [...new Set(
      payment.items
        .map(item => item.productId)
        .filter(productId => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId))
    )];
    const cartProductIdsToRemove = paidProductIds.filter(id => cartItems.some(item => item.product_id === id));
    if (!cartProductIdsToRemove.length) return;
    const { error } = await supabase.from('cart_items').delete()
      .eq('rider_id', profile.id).in('product_id', cartProductIdsToRemove);
    if (error) throw error;
    const refreshed = await fetchCart();
    if (!refreshed) throw new Error('Payment is complete, but your cart could not be refreshed. Retry this same cart update.');
    if (refreshed.some(item => cartProductIdsToRemove.includes(item.product_id))) {
      throw new Error('Payment is complete, but the purchased items remain in your cart. Retry the same cart update.');
    }
    setCartNotice('Paid items have been removed from your cart.');
  };

  return (
    <div className="relative mx-auto max-w-5xl">
      <div className={productDetailOpen || cartOpen ? 'hidden' : 'space-y-6 p-4 sm:p-6'}>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <ShoppingCart className="shrink-0 text-blue-600" size={28} />
            <div><h1 className="text-xl font-black text-slate-950 sm:text-2xl">Shop Marketplace</h1><p className="mt-1 text-xs text-slate-500">Discover products from MatMove merchants.</p></div>
          </div>
          <button type="button" onClick={() => { setCartOpen(true); void fetchCart(); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 text-sm font-extrabold text-sky-900 shadow-sm">
            <ShoppingCart size={17} /> Cart <span className="rounded-full bg-sky-700 px-2 py-0.5 text-xs font-black text-white">{cartItemCount}</span>
          </button>
        </header>
        {cartNotice && <p role="status" className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">{cartNotice}</p>}
        <section className="space-y-4 rounded-3xl border border-white bg-white/85 p-4 shadow-[0_12px_28px_rgba(25,74,88,.06)] sm:p-5" aria-label="Shop discovery">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-slate-950">Discover by category</h2>
              <p className="mt-1 text-xs text-slate-500">Browse products first, or search for a merchant by name.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {customerCoordinates
                ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-extrabold text-emerald-800"><MapPin size={13}/> Nearby location active</span>
                : customerArea
                  ? <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1.5 text-[11px] font-extrabold text-sky-800"><MapPin size={13}/> Saved area: {customerArea}</span>
                  : <span className="text-[11px] font-semibold text-slate-500">Use your location for nearby results.</span>}
              <button type="button" onClick={requestShopLocation} disabled={shopLocationState === 'loading'} className="min-h-10 rounded-xl bg-sky-700 px-3 text-xs font-extrabold text-white disabled:opacity-60">
                {shopLocationState === 'loading' ? 'Finding you…' : customerCoordinates ? 'Refresh location' : 'Use my location'}
              </button>
              {customerCoordinates && <button type="button" onClick={() => { setCustomerCoordinates(null); setShopLocationState('idle'); setShopLocationNotice('Location cleared. Using your saved city, if available.'); }} className="min-h-10 rounded-xl border border-sky-100 bg-white px-3 text-xs font-bold text-sky-800">Clear</button>}
            </div>
          </div>
          {shopLocationNotice && <p role="status" className="rounded-xl bg-sky-50 px-3 py-2.5 text-xs leading-5 text-sky-900">{shopLocationNotice}</p>}
          <p className="text-[11px] leading-5 text-slate-500">Your device location is used only to sort results during this Shop visit. It is not saved to your MatMove profile.</p>
          <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 shadow-inner">
            <Search size={18} className="shrink-0 text-sky-700"/>
            <input
              aria-label="Search products or merchants"
              type="search"
              value={shopSearch}
              onChange={event => setShopSearch(event.target.value)}
              placeholder="Search products or merchants"
              maxLength={100}
              className="min-w-0 flex-1 bg-transparent py-3 text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-500"
            />
            {shopSearch && <button type="button" aria-label="Clear Shop search" onClick={() => setShopSearch('')} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-slate-600"><X size={15}/></button>}
          </label>
          {categoryOptions.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Product categories">
              <button type="button" aria-pressed={!selectedShopCategory} onClick={() => setSelectedShopCategory('')} className={'shrink-0 rounded-full px-4 py-2.5 text-xs font-extrabold transition ' + (!selectedShopCategory ? 'bg-gradient-to-r from-emerald-700 to-sky-700 text-white shadow-sm' : 'bg-[#edf5f3] text-slate-700 hover:bg-sky-50')}>All categories</button>
              {categoryOptions.map(({category,count}) => (
                <button key={category} type="button" aria-pressed={selectedShopCategory===category} onClick={() => setSelectedShopCategory(current => current===category ? '' : category)} className={'shrink-0 rounded-full px-4 py-2.5 text-xs font-extrabold transition ' + (selectedShopCategory===category ? 'bg-gradient-to-r from-emerald-700 to-sky-700 text-white shadow-sm' : 'bg-[#edf5f3] text-slate-700 hover:bg-sky-50')}>
                  {category}<span className="ml-2 opacity-75">{count}</span>
                </button>
              ))}
            </div>
          ) : null}
          {categoryOptions.every(option => option.count === 0) && (
            <p className="rounded-2xl bg-[#f2f8f6] px-3 py-2.5 text-xs leading-5 text-slate-600">Categories are ready. Products will appear in each one as merchants classify their listings; search is available in the meantime.</p>
          )}
        </section>
        {productsError ? (
          <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{productsError}<button type="button" onClick={() => void fetchShopProducts()} className="ml-2 min-h-10 font-bold underline">Retry</button></div>
        ) : productsLoading && !products.length ? null : (
          <>
            {visibleMerchants.length > 0 && (
              <section className="space-y-3" aria-label="Matching merchants">
                <div className="flex items-end justify-between gap-3">
                  <div><h2 className="text-sm font-black text-slate-950">{normalizedQuery ? 'Matching merchants' : customerArea ? 'Merchants around your area' : 'MatMove merchants'}</h2><p className="mt-1 text-xs text-slate-500">{visibleMerchants.length} published storefront{visibleMerchants.length===1?'':'s'}</p></div>
                  <Store size={18} className="text-emerald-700"/>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {visibleMerchants.map(storefront => (
                    <Link key={storefront.merchant_id} to={`/shop/${storefront.slug}`} className="flex min-w-0 items-start gap-3 rounded-2xl border border-white bg-gradient-to-br from-white to-[#f1f8f6] p-4 shadow-[0_9px_22px_rgba(22,72,84,.06)] transition hover:-translate-y-0.5">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Store size={19}/></span>
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm font-extrabold text-slate-950">{storefront.display_name}</strong>
                        {storefront.description && <span className="mt-1 line-clamp-2 block text-xs leading-5 text-slate-600">{storefront.description}</span>}
                        {storefront.location_label && <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800"><MapPin size={12}/>{storefront.location_label}</span>}
                        <span className="mt-2 block text-[11px] font-semibold text-sky-800">{deliveryLabelForStorefront(storefront)}</span>
                      </span>
                      <ArrowRight size={16} className="mt-1 shrink-0 text-sky-700"/>
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <section className="space-y-3" aria-label="Shop products">
              <div className="flex items-end justify-between gap-3">
                <div><h2 className="text-sm font-black text-slate-950">{selectedShopCategory || (normalizedQuery ? 'Search results' : 'Products for you')}</h2><p className="mt-1 text-xs text-slate-500">{visibleProducts.length} available product{visibleProducts.length===1?'':'s'}{normalizedArea ? ' · local merchants shown first' : ' · newest listings first'}</p></div>
                {(selectedShopCategory || shopSearch) && <button type="button" onClick={() => {setSelectedShopCategory('');setShopSearch('');}} className="min-h-9 rounded-xl px-3 text-xs font-extrabold text-sky-800 underline underline-offset-4">Clear filters</button>}
              </div>
              {visibleProducts.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleProducts.map(product => {
                    const chatUrl = productWhatsAppUrl(product);
                    const storefront = product.merchant_id ? storefrontsByMerchant[product.merchant_id] : undefined;
                    const alreadyAdded = cartProductIds.has(product.id);
                    return (
                      <article key={product.id} className="mm-shop-product-card overflow-hidden rounded-3xl">
                        <ProductGallery product={product} onOpen={() => openProductDetails(product)} />
                        <div className="flex flex-1 flex-col justify-between p-4">
                          <div>
                            <button type="button" onClick={() => openProductDetails(product)} className="text-left text-base font-extrabold text-slate-950 underline-offset-4 hover:underline">{product.name}</button>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">{product.description}</p>
                            {product.category&&product.subcategory&&<div className="mt-2 flex flex-wrap gap-1.5"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800">{product.category}</span><span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-extrabold text-sky-800">{product.subcategory==='Other'?product.subcategory_other:product.subcategory}</span></div>}
                          </div>
                          <div className="mt-4 border-t border-slate-100 pt-3">
                            <span className="mb-3 block text-lg font-black text-emerald-800">{catalogMoney(product.price, product.currency ?? 'SLE')}</span>
                            {storefront && <Link to={`/shop/${storefront.slug}`} className="mb-3 inline-flex min-h-9 items-center text-xs font-extrabold text-emerald-800 underline decoration-emerald-300 underline-offset-4 hover:text-sky-800">Visit {storefront.display_name}</Link>}
                            <div className="mm-shop-card-actions grid grid-cols-2 gap-2">
                              <button type="button" disabled={cartBusy || alreadyAdded || !catalogCheckoutAllowed(product)} onClick={() => void handleAddToCart(product)} className="mm-shop-product-action flex items-center justify-center gap-1.5 rounded-xl bg-white px-2 py-3 text-xs font-extrabold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60">
                                <ShoppingCart size={14} /> {alreadyAdded ? 'Already added' : cartBusy ? 'Adding…' : 'Add to Cart'}
                              </button>
                              <button type="button" disabled={!catalogCheckoutAllowed(product)} onClick={() => openProductDetails(product)} className="mm-shop-product-action mm-shop-order-action flex items-center justify-center gap-1.5 rounded-xl px-2 py-3 text-xs font-extrabold text-white disabled:opacity-50">
                                <ArrowRight size={14} /> Preview
                              </button>
                              {chatUrl && <a href={chatUrl} target="_blank" rel="noopener noreferrer" aria-label={'Chat with the merchant about ' + product.name + ' on WhatsApp'} className="mm-shop-product-action mm-shop-whatsapp-action col-span-2 flex items-center justify-center gap-2 rounded-xl px-2 py-3 text-xs font-extrabold"><MessageCircle size={14} /> WhatsApp merchant</a>}
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : products.length === 0 ? (
                <p className="rounded-2xl bg-white px-4 py-8 text-center text-sm text-slate-500">No products are available yet. Published merchant storefronts will appear above when available.</p>
              ) : (
                <div className="rounded-2xl bg-white px-4 py-8 text-center">
                  <p className="text-sm font-extrabold text-slate-800">No matching products found.</p>
                  <p className="mt-2 text-xs text-slate-500">Try another product name, merchant name, or category.</p>
                  <button type="button" onClick={() => {setSelectedShopCategory('');setShopSearch('');}} className="mt-3 min-h-10 rounded-xl bg-sky-50 px-4 text-xs font-extrabold text-sky-800">Show all products</button>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {cartOpen && (
        <main className="mm-shop-cart" aria-label="Your shopping cart">
          <div className="mx-auto w-full max-w-3xl space-y-5 px-4 sm:px-6">
            <header className="flex items-center gap-3">
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Back to Shop" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-white bg-white text-slate-800 shadow-sm"><ArrowLeft size={19} /></button>
              <div className="min-w-0 flex-1"><p className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-700">MatMove Marketplace</p><h1 className="text-2xl font-black text-slate-950">Your Cart</h1><p className="mt-1 text-xs text-slate-500">{cartItemCount} item{cartItemCount === 1 ? '' : 's'} · {cartItems.length} product{cartItems.length === 1 ? '' : 's'}</p></div>
            </header>
            {cartNotice && <p role="status" className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">{cartNotice}</p>}
            {cartLoading && !cartItems.length ? null : cartError ? (
              <div role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">{cartError}<button type="button" onClick={() => void fetchCart()} className="ml-2 underline">Retry</button></div>
            ) : !cartItems.length ? (
              <section className="rounded-3xl border border-white bg-white p-8 text-center shadow-sm">
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-sky-50 text-sky-700"><ShoppingCart size={28} /></span>
                <h2 className="mt-4 text-lg font-black text-slate-950">Your cart is empty</h2>
                <p className="mt-2 text-sm text-slate-600">Products you add will appear here with their photos and quantities.</p>
                <button type="button" onClick={() => setCartOpen(false)} className="mt-5 min-h-11 rounded-xl bg-gradient-to-r from-emerald-700 to-sky-700 px-5 text-sm font-extrabold text-white">Browse the Shop</button>
              </section>
            ) : (
              <>
                <p className="rounded-2xl border border-sky-100 bg-sky-50/80 p-3 text-xs leading-5 text-sky-950">Each product appears once. Adjust its quantity here. Products from different merchants are reviewed in separate orders.</p>
                {cartGroups.map((group, index) => {
                  const orderable = group.filter(item => item.product && catalogCheckoutAllowed(item.product));
                  const groupTotalMinor = orderable.reduce((sum, item) => {
                    const price = Number(item.product?.price);
                    return Number.isFinite(price) && price > 0 ? sum + Math.round(price * 100) * item.quantity : sum;
                  }, 0);
                  return (
                    <section key={group[0]?.product?.merchant_id || group[0]?.id || index} className="space-y-3 rounded-3xl border border-white bg-white p-3 shadow-sm sm:p-4">
                      <header className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                        <div><h2 className="text-sm font-black text-slate-950">Merchant order {index + 1}</h2><p className="mt-1 text-xs text-slate-500">{group.length} product{group.length === 1 ? '' : 's'} in this order</p></div>
                        <span className="text-sm font-black text-emerald-800">SLE {(groupTotalMinor / 100).toFixed(2)}</span>
                      </header>
                      {group.map(item => {
                        const product = item.product;
                        const photo = product ? catalogPhotos(product)[0] : '';
                        return (
                          <article key={item.id} className="grid grid-cols-[92px_minmax(0,1fr)] gap-3 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                            <div className="h-24 w-[92px] overflow-hidden rounded-2xl bg-slate-100">
                              {photo ? <img src={photo} alt={product?.name || 'Cart product'} loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-slate-400"><ShoppingCart size={25} /></div>}
                            </div>
                            <div className="min-w-0">
                              <h3 className="break-words text-sm font-extrabold text-slate-950">{product?.name || 'Product no longer available'}</h3>
                              <p className="mt-1 text-xs text-slate-500">{product ? catalogMoney(product.price, product.currency ?? 'SLE', item.quantity) : 'This listing is no longer available.'}</p>
                              {(product?.is_available === false || product?.deleted_at) && <p className="mt-1 text-xs font-bold text-rose-700">Currently unavailable</p>}
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                                  <button type="button" aria-label={'Decrease quantity for ' + (product?.name || 'cart item')} disabled={item.quantity <= 1 || cartMutationId === item.id} onClick={() => void changeCartQuantity(item, item.quantity - 1)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-700 disabled:opacity-40"><Minus size={14} /></button>
                                  <span className="min-w-8 text-center text-xs font-black tabular-nums">{item.quantity}</span>
                                  <button type="button" aria-label={'Increase quantity for ' + (product?.name || 'cart item')} disabled={item.quantity >= 100 || cartMutationId === item.id} onClick={() => void changeCartQuantity(item, item.quantity + 1)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-700 disabled:opacity-40"><Plus size={14} /></button>
                                </div>
                                <button type="button" disabled={cartMutationId === item.id} onClick={() => void removeCartItem(item)} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-rose-700 disabled:opacity-50"><Trash2 size={13} /> Remove</button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                        <p className="text-xs text-slate-500">Only available SLE products can use wallet checkout.</p>
                        <button type="button" disabled={!orderable.length} onClick={() => openMerchantCartOrder(group)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-sky-700 px-4 text-xs font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45">
                          <ArrowRight size={15} /> Review order
                        </button>
                      </footer>
                    </section>
                  );
                })}
                <section className="rounded-3xl border border-sky-100 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-3"><span className="text-sm font-bold text-slate-600">Available SLE cart subtotal</span><strong className="text-xl font-black text-emerald-800">SLE {(cartSubtotalMinor / 100).toFixed(2)}</strong></div>
                  <p className="mt-2 text-xs leading-5 text-slate-500">Delivery and MatMove payment fees are calculated separately when you review each merchant order.</p>
                </section>
                <button type="button" onClick={() => setCartOpen(false)} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700">Continue shopping</button>
              </>
            )}
          </div>
        </main>
      )}

      {productDetailOpen && selectedProduct && (
        <main className="mm-shop-detail mx-auto max-w-3xl px-4 pb-4 pt-2 sm:px-6" aria-label={'Product details for ' + selectedProduct.name}>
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
              <span className={'rounded-full px-3 py-1.5 text-xs font-bold ' + (selectedProduct.is_available === false ? 'bg-slate-200 text-slate-600' : 'bg-emerald-100 text-emerald-800')}>{selectedProduct.is_available === false ? 'Sold out' : 'Available'}</span>
            </div>
            <p className="mt-3 text-2xl font-black text-emerald-800">{catalogMoney(selectedProduct.price, selectedProduct.currency ?? 'SLE')}</p>
            {selectedProduct.category&&selectedProduct.subcategory&&<div className="mt-3 flex flex-wrap gap-2"><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800">{selectedProduct.category}</span><span className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-extrabold text-sky-800">{selectedProduct.subcategory==='Other'?selectedProduct.subcategory_other:selectedProduct.subcategory}</span></div>}
            <div className="my-4 h-px bg-slate-200/80"/>
            <h2 className="text-sm font-extrabold text-slate-900">About this product</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selectedProduct.description?.trim() || 'The merchant has not added a product description yet.'}</p>
            <p className="mt-4 text-xs leading-5 text-slate-600">Product photos are supplied by the merchant. Availability and wallet checkout are checked again when you place your order.</p>
          </section>
          {cartNotice && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{cartNotice}</p>}
          <div className="mm-shop-detail-actions mt-4 grid gap-2">
            <button type="button" disabled={cartBusy || cartProductIds.has(selectedProduct.id) || !catalogCheckoutAllowed(selectedProduct)} onClick={() => void handleAddToCart(selectedProduct)} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-white bg-[#edf4f2] px-3 text-sm font-bold text-slate-800 shadow-[5px_5px_12px_rgba(22,56,72,.07),-5px_-5px_12px_rgba(255,255,255,.92)] disabled:opacity-45">
              <ShoppingCart size={17}/>{cartProductIds.has(selectedProduct.id) ? 'Already added' : cartBusy ? 'Adding…' : 'Add to cart'}
            </button>
            <button type="button" disabled={!catalogCheckoutAllowed(selectedProduct)} onClick={() => openProductOrder(selectedProduct)} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-700 to-sky-700 px-3 text-sm font-bold text-white shadow-lg shadow-emerald-900/15 disabled:opacity-45">
              <ArrowRight size={17}/>Order now
            </button>
            {productWhatsAppUrl(selectedProduct) && <a href={productWhatsAppUrl(selectedProduct)} target="_blank" rel="noopener noreferrer" aria-label={'Chat with the merchant about ' + selectedProduct.name + ' on WhatsApp'} className="mm-shop-whatsapp-action flex min-h-12 items-center justify-center gap-2 rounded-2xl px-2 text-sm font-bold"><MessageCircle size={17}/>Chat with merchant</a>}
          </div>
        </main>
      )}

      <dialog ref={checkoutDialog} onClose={() => { setOrderModalOpen(false); setSelectedProduct(null); }} className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-2xl border-0 bg-white p-5 shadow-2xl backdrop:bg-slate-950/60">
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-xl font-bold">{checkoutTitle}</h2><button type="button" aria-label="Close order checkout" className="text-slate-400" onClick={() => setOrderModalOpen(false)}><X size={20} /></button></div>
        {selectedProduct && (
          <label className="mb-3 block text-xs font-bold text-slate-700">
            Quantity
            <input type="number" min="1" max="100" value={orderQty} onChange={event => setOrderQty(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} className="mt-1 w-full rounded-xl border p-2.5 text-sm" />
          </label>
        )}
        <MerchantCheckout key={JSON.stringify(selectedProduct ? [{ productId: selectedProduct.id, quantity: orderQty }] : checkoutItems)} userId={profile.id} items={selectedProduct ? [{ productId: selectedProduct.id, quantity: orderQty }] : checkoutItems} initialPhone={profile.phone || profile.phone_number || ''} onPaid={handleCheckoutPaid}/>
      </dialog>
    </div>
  );
}
function normalizeShopText(value: unknown): string {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en').trim();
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