

















import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';

import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { resolveCustomerRole } from '../shared/customer-access.js';
import { catalogMoney, catalogCheckoutAllowed } from '@/lib/catalogMoney';
import { customerPasscode } from '@/lib/customerPasscode';
import { customerHelpSection } from '@/lib/customerHelpNavigation';
import HistoryDateFilter from '@/components/HistoryDateFilter';
import { useCustomerAppearance, type CustomerAppearanceMode } from '@/context/CustomerAppearance';

import { LandingPage } from '@/pages/LandingPage';
import {
  LoginPage,
  SignupPage,
  AuthCallbackPage,
} from '@/pages/AuthPages';
import {
  UpdatePassword,
} from '@/pages/UpdatePassword';
import { ForgotPasswordPage, ForgotPasscodePage } from '@/pages/PasswordPages';




import {
  UserCircle,
  Users,
  Gift,
  LogOut,
  Globe,
  ShieldAlert,
  Home,
  Wallet,
  Navigation,
  ShoppingBag,
  Store,
  LockKeyhole,
  ShoppingCart,
  ArrowRight,
  ArrowLeft,
  Trash2,
  BarChart2,
  Clock,
  TrendingUp,
  DollarSign,
  CheckCircle2,
  AlertCircle,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';


const PortalHome = lazy(() => import('@/components/PortalHome'));
const RiderDashboard = lazy(() =>
  import('@/pages/RiderDashboard').then(module => ({default: module.RiderDashboard}))
);
const DriverDashboard = lazy(() =>
  import('@/pages/DriverDashboard').then(module => ({default: module.DriverDashboard}))
);
const MerchantDashboard = lazy(() =>
  import('@/pages/MerchantDashboard').then(module => ({default: module.MerchantDashboard}))
);
const ArcadeGames = lazy(() =>
  import('@/components/ArcadeGames').then(module => ({default: module.ArcadeGames}))
);
const ActivityAnalytics = lazy(() => import('@/components/ActivityAnalytics'));
const MerchantAnalytics = lazy(() => import('@/components/MerchantAnalytics'));
const CustomerPasscode = lazy(() => import('@/components/CustomerPasscode'));
const InviteEarn = lazy(() => import('@/components/InviteEarn'));
const MatMoveHelp = lazy(() => import('@/components/MatMoveHelp'));
const SupportMediaPage = lazy(() => import('@/components/SupportMediaPage'));
const NotificationBell = lazy(() => import('@/components/NotificationBell'));
const NotificationPreferences = lazy(() => import('@/components/NotificationPreferences'));
const SafetyEmergency = lazy(() => import('@/components/SafetyEmergency'));
const ReceivePayLinkPage = lazy(() => import('@/pages/ReceivePayLinkPage'));
const ReceivePaymentCompletePage = lazy(() => import('@/pages/ReceivePayLinkPage').then(m => ({default: m.ReceivePaymentCompletePage})));
const CustomerHome = lazy(() => import('@/components/CustomerHome'));
const PortalGuide = lazy(() => import('@/components/PortalGuide'));
const AccountProfile = lazy(() => import('@/components/AccountProfile'));
const AccountIdentity = lazy(() => import('@/components/AccountProfile').then(module => ({ default: module.AccountIdentity })));
const PasskeySecurity = lazy(() => import('@/components/AccountProfile').then(module => ({ default: module.PasskeySecurity })));
const CustomerAppSecurity = lazy(() => import('@/components/CustomerAppSecurity'));
const MerchantCheckout = lazy(() => import('@/components/MerchantCheckout'));
const AccountPolicy = lazy(() => import('@/components/AccountPolicy').then(m => ({default: m.AccountPolicy})));
const RoleSelectionPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.RoleSelectionPage})));
const KycWorkspace = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.KycWorkspace})));
const PersonalInfoPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.PersonalInfoPage})));
const IdentityPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.IdentityPage})));
const DocumentsPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.DocumentsPage})));
const SelfiePage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.SelfiePage})));
const VehicleSelectionPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.VehicleSelectionPage})));
const ReviewPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.ReviewPage})));
const SubmittedPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.SubmittedPage})));
const VerificationPage = lazy(() => import('@/pages/OnboardingPages').then(m => ({default: m.VerificationPage})));

type PortalSection =
  | 'home'
  | 'ride'
  | 'delivery'
  | 'services'
  | 'wallet'
  | 'trips'
  | 'shop'
  | 'inventory'
  | 'account';

type CustomerRole =
  | 'rider'
  | 'driver'
  | 'merchant';

type CustomerProfile = {
  id: string; role: CustomerRole; email?: string | null; phone?: string | null;
  phone_number?: string | null; first_name?: string | null; last_name?: string | null;
  full_name?: string | null; kyc_status?: string | null; kyc_rejection_reason?: string | null;
  [key: string]: unknown;
};
type CustomerWallet = { balance?: number | string | null; wallets?: unknown[]; [key: string]: unknown };
type MerchantSummary = { business_name?: string | null; full_name?: string | null };
type CartProduct = { id: string; merchant_id?: string | null; merchant?: MerchantSummary | null; name?: string | null; price?: number | string | null; currency?: string | null; is_available?: boolean | null; [key: string]: unknown };
type CustomerCartItem = { id: string; product_id?: string | null; product?: CartProduct | null; quantity?: number | null; [key: string]: unknown };
type CustomerOrder = { id: string; status?: string | null; price?: number | string | null; product_name?: string | null; quantity?: number | null; wallet_payment_status?: string | null; wallet_payment_id?: string | null; merchant?: MerchantSummary | null; created_at?: string | null; [key: string]: unknown };
type RiderOrderStatus = 'all' | 'pending' | 'completed' | 'cancelled';
type CustomerBooking = { status?: string | null; fare_amount?: number | string | null; [key: string]: unknown };
type AnalyticsSummary = { primaryMetric: number; completed: number; pending: number; totalCount: number };
type AccountSectionProps = { profile: CustomerProfile; wallet: CustomerWallet | null; loggingOut: boolean; onLogout: () => void; onBack: () => void; onLock: () => void; onServices: () => void; onNavigate: (destination:string) => void; };

const CUSTOMER_PROFILE_COLUMNS = 'id,first_name,last_name,phone,email,date_of_birth,nationality,country,residential_address,city,kyc_status,created_at,updated_at,full_name,phone_number,address,role,vehicle_type,plate_number,driver_license_no,business_name,business_type,tax_id,id_card_url,selfie_url,license_doc_url,business_doc_url,operating_region,id_card_back_url,is_wallet_frozen,customer_onboarding_role,customer_account_started_at,kyc_rejection_reason,kyc_reviewed_at,kyc_reviewed_by,kyc_review_version,is_payroll_staff,account_deletion_requested_at';

function nextFreetownDayBoundary(value: string): string {
  // Africa/Freetown is UTC+0; the exclusive next-day boundary keeps date filters correct at local midnight.
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return fallback;
}

export function PortalApp() {
  const {session,signOut}=useAuth();
  if(!session?.user?.id)return <Navigate to="/login" replace/>;
  return <CustomerPasscode key={session.user.id} userId={session.user.id} onLogout={signOut}>{lock=><PortalContent onPrivacyLock={lock}/>}</CustomerPasscode>;
}

function OfflineStatus(){
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine!==false);
 useEffect(()=>{
  const connected=()=>setOnline(true);
  const disconnected=()=>setOnline(false);
  window.addEventListener('online',connected);
  window.addEventListener('offline',disconnected);
  return()=>{window.removeEventListener('online',connected);window.removeEventListener('offline',disconnected);};
 },[]);
 if(online)return null;
 return <div role="status" className="mx-auto max-w-6xl px-4 pt-2"><p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">Offline mode · saved information only. Wallet actions, new ride requests and ticket purchases need an internet connection.</p></div>;
}

function PortalContent({onPrivacyLock}:{onPrivacyLock:()=>void}) {
  const navigate = useNavigate();
  const location = useLocation();
  const {session:portalSession}=useAuth();
  const sectionOwner=portalSession?.user.id||'';
  const sessionUser=portalSession?.user;
  const activeCustomerRole = portalSession?.activeRole && portalSession?.roles?.includes(portalSession.activeRole)
    ? portalSession.activeRole : portalSession?.roles?.[0];
  const initialProfile=sessionUser?.id&&activeCustomerRole?{
    id:sessionUser.id,
    email:sessionUser.email||'',
    phone:sessionUser.phone||'',
    first_name:sessionUser.firstName||'',
    last_name:sessionUser.lastName||'',
    full_name:[sessionUser.firstName,sessionUser.lastName].filter(Boolean).join(' '),
    role:activeCustomerRole,
    kyc_status:portalSession?.kycStatus||'not_started'
  }:null;

  const [profile, setProfile] =
    useState<CustomerProfile | null>(initialProfile as CustomerProfile | null);

  const [wallet, setWallet] =
    useState<CustomerWallet | null>(null);

  const [loading, setLoading] =
    useState(!initialProfile);

  const [portalError, setPortalError] =
    useState('');

  // Restore the same portal tab and booking after a passcode lock, reload or app resume.
  const savedSections: PortalSection[] = ['home','ride','services','wallet','trips','account',...(activeCustomerRole==='rider'?['shop' as PortalSection,'delivery' as PortalSection]:activeCustomerRole==='merchant'?['inventory' as PortalSection]:[])];
  const [activeSection, setActiveSection] = useState<PortalSection>(() => {
    const driverHome: PortalSection = activeCustomerRole === 'driver' ? 'ride' : 'home';
    const requested = new URLSearchParams(location.search).get('section') as PortalSection | null;
    if (requested && savedSections.includes(requested)) return requested;
    try {
      const saved = sessionStorage.getItem(`matmove:portal-section:v1:${sectionOwner}`) as PortalSection | null;
      if (!saved || !savedSections.includes(saved)) return driverHome;
      return activeCustomerRole === 'driver' && saved === 'home' ? 'ride' : saved;
    } catch { return driverHome; }
  });
  const [resumeTripId, setResumeTripId] = useState<string | null>(() => {
    try { return localStorage.getItem(`matmove:active-booking:v1:${sectionOwner}`); }
    catch { return null; }
  });
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has('section')) return;
    params.delete('section');
    const nextSearch = params.toString();
    navigate({pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '', hash: location.hash}, {replace:true});
  }, [location.pathname, location.search, location.hash, navigate]);
  const rememberTrip = (bookingId: string | null) => {
    try {
      const key = `matmove:active-booking:v1:${sectionOwner}`;
      if (bookingId) localStorage.setItem(key, bookingId);
      else localStorage.removeItem(key);
    } catch { /* Server-side unfinished-booking recovery remains authoritative. */ }
    setResumeTripId(bookingId);
  };
  const [guideReplay,setGuideReplay]=useState(0);
  const [sectionTransitioning,setSectionTransitioning]=useState(false);
  const previousSectionRef=useRef(activeSection);
  useEffect(()=>{
    if(previousSectionRef.current===activeSection)return;
    previousSectionRef.current=activeSection;
    setSectionTransitioning(true);
    const timeout=window.setTimeout(()=>setSectionTransitioning(false),260);
    return ()=>window.clearTimeout(timeout);
  },[activeSection]);
  useEffect(()=>{if(!sectionOwner||profile?.id!==sectionOwner)return;const sections=['home','ride','services','wallet','trips','account',...(profile.role==='rider'?['shop','delivery']:profile.role==='merchant'?['inventory']:[])];if(!sections.includes(activeSection)){setActiveSection('home');return;}try{sessionStorage.setItem(`matmove:portal-section:v1:${sectionOwner}`,activeSection);}catch{/* Session storage may be unavailable. */}},[sectionOwner,profile?.id,profile?.role,activeSection]);

  const [loggingOut, setLoggingOut] =
    useState(false);
  const [logoutError, setLogoutError] = useState('');

  const handleLogout = async () => {
    if (loggingOut) return;

    setLoggingOut(true);
    setLogoutError('');

    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;

      try {
        localStorage.removeItem('matmove_last_active');
      } catch {
        // Sign-out has succeeded; local cleanup is best-effort.
      }

      navigate('/login', { replace: true });
    } catch (err: unknown) {
      setLogoutError(errorMessage(err, 'Unable to sign out. Check your connection and try again.'));
    } finally {
      setLoggingOut(false);
    }
  };

  const fetchUserData =
    useCallback(async () => {
      try {
        setPortalError('');
        if (!profile?.id) setLoading(true);

        const {
          data: { session },
        } =
          await supabase.auth.getSession();

        if (!session?.user) {
          throw new Error(
            'No active session.'
          );
        }

        const userId = session.user.id;

        const {
          data: profileData,
          error: profileError,
        } = await supabase
          .from('profiles')
          .select(CUSTOMER_PROFILE_COLUMNS)
          .eq('id', userId)
          .maybeSingle();

        if (profileError) {
          throw profileError;
        }

        if (!profileData) {
          navigate('/select-role', {
            replace: true,
          });
          return;
        }

        const { data: assignedRoles, error: roleError } = await supabase.from('user_roles').select('role').eq('profile_id', userId);
        if (roleError) throw roleError;
        const resolvedRole = resolveCustomerRole(profileData, assignedRoles || []);
        if (!resolvedRole) throw new Error('Your customer account type needs completing. Sign in again and finish account setup.');
        const {
          data: walletData,
        } = await supabase
          .from('wallets')
          .select('*')
          .eq('user_id', userId);

        const sleWallet = (
          walletData || []
        ).find(
          item =>
            String(
              item.currency || ''
            ).toUpperCase() === 'SLE'
        );

        setProfile({
          ...profileData,
          id: userId,
          email: session.user.email,
          role: resolvedRole,
        });

        setWallet({
          ...(sleWallet || {
            balance: 0,
          }),
          wallets: walletData || [],
        });
      } catch (err: unknown) {
        if (!profile?.id) setPortalError(errorMessage(err, 'Unable to load your account.'));
      } finally {
        setLoading(false);
      }
    }, [profile?.id, navigate]);

  useEffect(() => {
    fetchUserData();
  }, [fetchUserData]);

  useEffect(() => {
    const userId = profile?.id;
    if (!userId) return;
    let active = true;
    const refresh = async () => {
      const {data, error} = await supabase.from('profiles').select(CUSTOMER_PROFILE_COLUMNS).eq('id', userId).single();
      if (active && !error && data) setProfile(old => old?.id === userId ? { ...old, ...data } as CustomerProfile : old);
    };
    const channel = supabase.channel(`customer-kyc-status:${userId}`).on('postgres_changes', {event:'UPDATE', schema:'public', table:'profiles', filter:`id=eq.${userId}`, select:['id']}, () => void refresh()).subscribe();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 15000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); void supabase.removeChannel(channel); };
  }, [profile?.id]);

  // The secure passcode gate mounts this screen before profile reads complete.
  // Do not construct the guide, header or dashboards with a null profile.
  if (loading || (!profile && !portalError)) {
    return <CustomerWorkspaceLoading fullScreen label="Checking your account and preparing your live workspace…"/>;
  }

  if (portalError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white p-8 text-center rounded-3xl">
          <h2 className="text-xl font-bold text-red-600 mb-2">
            Error
          </h2>

          <p>{portalError}</p>
          {logoutError && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{logoutError}</p>}

          <button
            onClick={() =>
              void fetchUserData()
            }
            className="mt-4 rounded-xl bg-blue-600 p-3 text-white"
          >
            Retry
          </button>

          <button
            onClick={() =>
              void handleLogout()
            }
            className="block mt-4"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <main role="status" className="flex min-h-[50dvh] items-center justify-center p-6 text-sm text-slate-600">Your profile could not be loaded. Retry or sign out to continue.</main>;
  }

  const role =
    profile?.role as CustomerRole;

  const guide=<Suspense fallback={null}><PortalGuide key={`${profile.id}:${role}`} userId={profile.id} role={role} verified={profile.kyc_status==='approved'} replay={guideReplay} onNavigate={setActiveSection} onVerify={()=>{if(profile.kyc_status==='approved')return;sessionStorage.setItem('ob_role',role);navigate('/onboarding/personal?resume=1');}}/></Suspense>;
  const openHelpDestination=(destination:string)=>setActiveSection(customerHelpSection(destination,role) as PortalSection);
  const accountHeader=(
    <header className="border-b border-slate-200 bg-white/95 px-3 pt-[env(safe-area-inset-top)] shadow-sm backdrop-blur">
      <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" aria-label="Replay Quick guide" title="Quick guide" onClick={()=>setGuideReplay(n=>n+1)} className="flex min-h-11 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50">Quick guide</button>
          {activeSection==='home'&&(
            <Suspense fallback={<span className="h-11 w-11" />}>
              <NotificationBell key={`header-notifications:${profile.id}`} userId={profile.id} onNavigate={openHelpDestination}/>
            </Suspense>
          )}
          <Suspense fallback={null}><MatMoveHelp key={`help:${profile.id}:${role}`} userId={profile.id} context={{role}} onNavigate={openHelpDestination}/></Suspense>
        </div>
        <button type="button" aria-label="Open your profile" title="Profile" aria-current={activeSection==='account'?'page':undefined} onClick={()=>setActiveSection('account')} className="flex min-h-11 min-w-0 max-w-[min(48vw,240px)] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-slate-700 hover:bg-slate-50"><Suspense fallback={<UserCircle size={20}/>}><AccountIdentity key={`account-identity:${profile.id}`} userId={profile.id} fallbackName={profile.full_name || profile.email || 'MatMove account'}/></Suspense></button>
      </div>
    </header>
  );

  if (
    activeSection === 'account'
  ) {
    return (
      <>{guide}
      <div className="portal-shell min-h-screen bg-slate-50 pb-32">
        {accountHeader}
        <OfflineStatus />
        {logoutError && <p role="alert" className="mx-auto mt-3 max-w-6xl rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{logoutError}</p>}
        <div className={sectionTransitioning ? 'mm-section-enter' : undefined}>
          <AccountSection
            profile={profile}
            wallet={wallet}
            loggingOut={loggingOut}
            onLogout={handleLogout}
            onLock={onPrivacyLock}
            onBack={() =>
              setActiveSection('home')
            }
            onServices={() => setActiveSection('services')}
            onNavigate={openHelpDestination}
          />
        </div>

        {role === 'driver' && <Suspense fallback={null}><DriverDashboard profile={profile} wallet={wallet} activeSection="home" isWorkspaceVisible={false} onOpenRequests={() => setActiveSection('ride')} onResumeTrip={(bookingId:string)=>{rememberTrip(bookingId);setActiveSection('ride');}} /></Suspense>}
        <PortalNavigation
          activeSection={activeSection}
          onNavigate={setActiveSection}
          role={role}
        />
      </div>
      </>
    );
  }

  return (
    <>{guide}
    <div className="portal-shell relative min-h-screen bg-slate-50 pb-32 [&_.mm-home-heading>button]:hidden">
      {accountHeader}
        <OfflineStatus />
      <div className="mx-auto max-w-6xl px-4"><KycStatusNotice profile={profile} onVerify={() => { sessionStorage.setItem('ob_role', role); navigate('/onboarding/personal?resume=1'); }}/></div>
      {activeSection !== 'home' && activeSection !== 'services' && (
        <div className="mx-auto flex max-w-6xl justify-start px-4 pt-4 pb-1">
          <button type="button" aria-label={activeSection === 'ride' || activeSection === 'delivery' ? 'Back to Home' : 'Back to Services'} title={activeSection === 'ride' || activeSection === 'delivery' ? 'Home' : 'Services'} onClick={() => setActiveSection(activeSection === 'ride' || activeSection === 'delivery' ? 'home' : 'services')} className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
            <ArrowLeft size={19}/>
          </button>
        </div>
      )}
      <div className={sectionTransitioning ? 'mm-section-enter' : undefined}>
        <Suspense fallback={<CustomerWorkspaceLoading />}>
          {activeSection === 'home' && <CustomerHome key={`${profile.id}:${role}`} profile={profile} onNavigate={setActiveSection} />}
          {activeSection === 'services' && <PortalHome key={`${profile.id}:${role}:services`} profile={profile} mode="services" onNavigate={setActiveSection} />}
          {activeSection !== 'home' && activeSection !== 'services' && role === 'rider' && (
            <RiderDashboard
              profile={profile}
              wallet={wallet}
              activeSection={activeSection === 'ride' ? 'home' : activeSection}
              resumeTripId={resumeTripId}
              onResumeTrip={(bookingId:string)=>{rememberTrip(bookingId);setActiveSection('ride');}}
              onOpenTrips={(bookingId?:string|null)=>{if(bookingId)rememberTrip(bookingId);setActiveSection('trips');}}
              onBack={() => setActiveSection('home')}
            />
          )}

          {role === 'driver' && (
            <DriverDashboard
              profile={profile}
              wallet={wallet}
              activeSection={activeSection === 'ride' ? 'home' : activeSection}
              isWorkspaceVisible={activeSection === 'ride' || activeSection === 'wallet'}
              onOpenRequests={() => setActiveSection('ride')}
              resumeTripId={resumeTripId}
              onResumeTrip={(bookingId:string)=>{rememberTrip(bookingId);setActiveSection('ride');}}
            />
          )}

          {activeSection !== 'home' && activeSection !== 'services' && role === 'merchant' && (
            <MerchantDashboard
              profile={profile}
              wallet={wallet}
              activeSection={activeSection === 'ride' ? 'home' : activeSection}
              resumeTripId={resumeTripId}
              onResumeTrip={(bookingId:string)=>{rememberTrip(bookingId);setActiveSection('ride');}}
              onOpenTrips={(bookingId?:string|null)=>{if(bookingId)rememberTrip(bookingId);setActiveSection('trips');}}
              onBack={() => setActiveSection('home')}
            />
          )}
        </Suspense>
      </div>

      <PortalNavigation
        activeSection={activeSection}
        onNavigate={(section:PortalSection)=>setActiveSection(section)}
        role={role}
      />
    </div>
    </>
  );
}


function CustomerWorkspaceLoading({label='Preparing your MatMove workspace…',fullScreen=false}:{label?:string;fullScreen?:boolean}) {
  return (
    <section role="status" aria-live="polite" aria-label="Syncing MatMove" className={fullScreen ? "relative grid min-h-[100dvh] place-items-center overflow-hidden bg-[linear-gradient(145deg,#f3faf8_0%,#edf6fc_55%,#f8fbff_100%)] px-5 py-10" : "mx-auto max-w-6xl px-4 py-8"}>
      {fullScreen && <><div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-emerald-200/55 blur-3xl"/><div aria-hidden="true" className="pointer-events-none absolute -bottom-28 -right-20 h-96 w-96 rounded-full bg-sky-200/60 blur-3xl"/></>}
      <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-[2rem] border border-white/90 bg-white/65 p-7 text-center shadow-[0_24px_75px_rgba(16,50,83,.13)] backdrop-blur-2xl sm:p-9">
        <div className="mm-sync-morph" aria-hidden="true"><img src="/logo.jpg" alt=""/></div>
        <p className="mt-6 text-[10px] font-black uppercase tracking-[.22em] text-emerald-800">MatMove · Your everyday, connected</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[#102d49] sm:text-2xl">Syncing your MatMove experience</h2>
        <p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-slate-600">{label}</p>
        <div className="mx-auto mt-7 h-1.5 max-w-xs overflow-hidden rounded-full bg-slate-100"><div className="h-full w-1/3 motion-safe:animate-pulse rounded-full bg-gradient-to-r from-emerald-600 to-sky-500"/></div>
        <div className="mt-5 flex items-center justify-center gap-2 text-[10px] font-semibold text-slate-400"><span className="h-1.5 w-1.5 motion-safe:animate-pulse rounded-full bg-emerald-500"/><span>SECURE SESSION</span><span className="text-slate-300">·</span><span>LIVE WORKSPACE</span></div>
      </div>
    </section>
  );
}

function KycStatusNotice({profile, onVerify}: {profile: CustomerProfile | null; onVerify: () => void}) {
  if (!profile || profile.kyc_status === 'approved') return null;
  const status = profile.kyc_status || '';
  const rejected = ['rejected','declined','resubmission_required'].includes(status);
  const pending = profile.role !== 'rider' && ['submitted','pending','under_review'].includes(status);
  return <section role="status" className={`my-4 rounded-2xl border p-4 ${rejected ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
    <h2 className="font-bold">{rejected ? status === 'resubmission_required' ? 'Verification update required' : 'Verification rejected' : pending ? 'Approval pending' : 'Verify your identity'}</h2>
    <p className="mt-1 whitespace-pre-wrap text-sm">{rejected ? profile.kyc_rejection_reason || 'Contact MatMove support for your review details.' : pending ? 'Your dashboard is available. Wallet features unlock after administrator approval.' : 'You can load your rider wallet. Complete verification to unlock transfers and withdrawals.'}</p>
    <button type="button" onClick={onVerify} className="mt-3 font-bold underline">{rejected ? 'Correct and resubmit verification' : pending ? 'Continue verification draft' : 'Verify identity →'}</button>
  </section>;
}

function AccountSection({
  profile,
  wallet,
  loggingOut,
  onLogout,
  onBack,
  onLock,
  onServices,
  onNavigate,
}: AccountSectionProps) {
  const navigate = useNavigate();
  const {mode, resolvedMode, setMode} = useCustomerAppearance();
  const resumeVerification = () => { if (profile.kyc_status === 'approved') return; sessionStorage.setItem('ob_role', profile.role); navigate('/onboarding/personal?resume=1'); };
  const [activePanel, setActivePanel] = useState<string | null>(null);
  const [viewingGames, setViewingGames] = useState(false);
  const [viewingWallet, setViewingWallet] = useState(false);
  const [
    showDeleteConfirm,
    setShowDeleteConfirm,
  ] = useState(false);

  const [deletePin, setDeletePin] = useState('');
  const [deleteRequestBusy,setDeleteRequestBusy]=useState(false);
  const [deleteRequestError,setDeleteRequestError]=useState('');
  const [deleteRequestNotice,setDeleteRequestNotice]=useState('');
  const [deleteRequestStatus,setDeleteRequestStatus]=useState<string|null>(null);

  const [
    viewingAnalytics,
    setViewingAnalytics,
  ] = useState(false);

  const [
    analyticsTimeframe,
    setAnalyticsTimeframe,
  ] = useState<
    'daily' | 'weekly' | 'monthly'
  >('daily');

  const [
    analyticsData,
    setAnalyticsData,
  ] = useState<AnalyticsSummary>({
    primaryMetric: 0,
    completed: 0,
    pending: 0,
    totalCount: 0,
  });

  const [cartItems, setCartItems] =
    useState<CustomerCartItem[]>([]);

  const [riderOrders, setRiderOrders] =
    useState<CustomerOrder[]>([]);
  const [riderOrdersTotal, setRiderOrdersTotal] = useState(0);
  const [riderOrdersHasMore, setRiderOrdersHasMore] = useState(false);
  const [riderOrdersLoading, setRiderOrdersLoading] = useState(false);
  const [riderOrdersError, setRiderOrdersError] = useState('');
  const riderOrdersRequest = useRef(0);
  const [showAllRiderOrders, setShowAllRiderOrders] = useState(false);
  useEffect(()=>{
    if(!showAllRiderOrders)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.body.style.overflow=previous;};
  },[showAllRiderOrders]);
  const [riderOrderFromDate, setRiderOrderFromDate] = useState('');
  const [riderOrderToDate, setRiderOrderToDate] = useState('');
  const [riderOrderSearchDraft, setRiderOrderSearchDraft] = useState('');
  const [riderOrderSearch, setRiderOrderSearch] = useState('');

  const [
    viewingCartOrders,
    setViewingCartOrders,
  ] = useState(false);

  const [cartOrderTab, setCartOrderTab] =
    useState<'cart' | 'orders'>('cart');

  const [orderFilter, setOrderFilter] =
    useState<
      'all' | 'pending' | 'completed' | 'cancelled'
    >('all');

  const fetchCartAndOrders = useCallback(async () => {
    if (profile.role !== 'rider') return;
    const requestId = ++riderOrdersRequest.current;

    const { data: cartData } = await supabase
      .from('cart_items')
      .select('*, product:product_id(*)')
      .eq('rider_id', profile.id);

    if (cartData) setCartItems(Array.isArray(cartData) ? cartData : []);

    const { data: orderData, count: orderCount, error: orderError } = await supabase
      .from('app_orders')
      .select('*, merchant:merchant_id(business_name, full_name)', { count: 'exact' })
      .eq('rider_id', profile.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(0, 4);

    if (requestId !== riderOrdersRequest.current) return;
    if (orderError) {
      setRiderOrdersError(errorMessage(orderError, 'Your order history could not be loaded.'));
      return;
    }

    const rows = Array.isArray(orderData) ? orderData as CustomerOrder[] : [];
    setRiderOrders(rows);
    setRiderOrdersTotal(typeof orderCount === 'number' ? orderCount : rows.length);
    setRiderOrdersHasMore((typeof orderCount === 'number' ? orderCount : rows.length) > rows.length);
    setRiderOrdersError('');
  }, [profile.id, profile.role]);

  const loadRiderOrdersPage = useCallback(async ({
    offset, fromDate, toDate, status, search,
  }: {
    offset: number; fromDate: string; toDate: string; status: RiderOrderStatus; search: string;
  }) => {
    if (profile.role !== 'rider') return;
    const requestId = ++riderOrdersRequest.current;
    setRiderOrdersLoading(true);
    setRiderOrdersError('');

    try {
      let query = supabase
        .from('app_orders')
        .select('*, merchant:merchant_id(business_name, full_name)', { count: 'exact' })
        .eq('rider_id', profile.id);

      if (status !== 'all') query = query.eq('status', status);
      if (fromDate) query = query.gte('created_at', `${fromDate}T00:00:00.000Z`);
      if (toDate) {
        const exclusiveEnd = nextFreetownDayBoundary(toDate);
        if (!exclusiveEnd) throw new Error('Choose a valid end date.');
        query = query.lt('created_at', exclusiveEnd);
      }
      if (search.trim()) query = query.ilike('product_name', `%${search.trim()}%`);

      const { data, count, error } = await query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + 49);

      if (requestId !== riderOrdersRequest.current) return;
      if (error) throw error;

      const rows = Array.isArray(data) ? data as CustomerOrder[] : [];
      setRiderOrders(current => {
        if (offset === 0) return rows;
        const seen = new Set(current.map(order => order.id));
        return [...current, ...rows.filter(order => !seen.has(order.id))];
      });
      const total = typeof count === 'number' ? count : offset + rows.length;
      setRiderOrdersTotal(total);
      setRiderOrdersHasMore(offset + rows.length < total);
    } catch (error) {
      if (requestId === riderOrdersRequest.current) {
        setRiderOrdersError(errorMessage(error, 'Your order history could not be loaded.'));
        if (offset === 0) {
          setRiderOrders([]);
          setRiderOrdersTotal(0);
          setRiderOrdersHasMore(false);
        }
      }
    } finally {
      if (requestId === riderOrdersRequest.current) setRiderOrdersLoading(false);
    }
  }, [profile.id, profile.role]);

  const fetchAnalytics = useCallback(async () => {
    const now = new Date();
    const timeLimit = new Date();

    if (
      analyticsTimeframe === 'daily'
    ) {
      timeLimit.setHours(0, 0, 0, 0);
    }

    if (
      analyticsTimeframe === 'weekly'
    ) {
      timeLimit.setDate(
        now.getDate() - 7
      );
    }

    if (
      analyticsTimeframe === 'monthly'
    ) {
      timeLimit.setDate(1);
    }

    if (
      profile.role === 'merchant'
    ) {
      const { data } = await supabase
        .from('app_orders')
        .select('*')
        .eq(
          'merchant_id',
          profile.id
        )
        .gte(
          'created_at',
          timeLimit.toISOString()
        );

      if (
        data &&
        Array.isArray(data)
      ) {
        let rev = 0;
        let comp = 0;
        let pend = 0;

        data.forEach((o: CustomerOrder) => {
          if (
            o.status === 'completed'
          ) {
            rev += Number(o.price || 0);
            comp += 1;
          } else {
            pend += 1;
          }
        });

        setAnalyticsData({
          primaryMetric: rev,
          completed: comp,
          pending: pend,
          totalCount: data.length,
        });
      }
    } else if (
      profile.role === 'driver'
    ) {
      const { data } = await supabase
        .from('bookings')
        .select('*')
        .eq(
          'driver_id',
          profile.id
        )
        .gte(
          'created_at',
          timeLimit.toISOString()
        );

      if (
        data &&
        Array.isArray(data)
      ) {
        let earnings = 0;
        let comp = 0;
        let pend = 0;

        data.forEach((b: CustomerBooking) => {
          if (
            b.status === 'completed'
          ) {
            earnings +=
              Number(
                b.fare_amount || 0
              ) * 0.85;
            comp += 1;
          } else if (
            b.status === 'accepted' ||
            b.status === 'in_progress'
          ) {
            pend += 1;
          }
        });

        setAnalyticsData({
          primaryMetric: earnings,
          completed: comp,
          pending: pend,
          totalCount: data.length,
        });
      }
    } else if (
      profile.role === 'rider'
    ) {
      const {
        data: orders,
      } = await supabase
        .from('app_orders')
        .select('*')
        .eq(
          'rider_id',
          profile.id
        )
        .gte(
          'created_at',
          timeLimit.toISOString()
        );

      const {
        data: bookings,
      } = await supabase
        .from('bookings')
        .select('*')
        .eq(
          'rider_id',
          profile.id
        )
        .gte(
          'created_at',
          timeLimit.toISOString()
        );

      let spent = 0;
      let comp = 0;
      let pend = 0;

      (orders || []).forEach(
        (o: CustomerOrder) => {
          if (
            o.status === 'completed'
          ) {
            spent += Number(
              o.price || 0
            );
            comp += 1;
          } else {
            pend += 1;
          }
        }
      );

      (bookings || []).forEach(
        (b: CustomerBooking) => {
          if (
            b.status === 'completed'
          ) {
            spent += Number(
              b.fare_amount || 0
            );
            comp += 1;
          } else if (
            b.status === 'pending' ||
            b.status === 'accepted' ||
            b.status === 'in_progress'
          ) {
            pend += 1;
          }
        }
      );

      setAnalyticsData({
        primaryMetric: spent,
        completed: comp,
        pending: pend,
        totalCount:
          (orders?.length || 0) +
          (bookings?.length || 0),
      });
    }
  }, [analyticsTimeframe, profile.id, profile.role]);

  useEffect(() => {
    if (
      profile.role === 'rider'
    ) {
      void fetchCartAndOrders();
    }

    if (viewingAnalytics && !['rider', 'driver', 'merchant'].includes(profile.role)) {
      void fetchAnalytics();
    }
  }, [
    profile.id,
    profile.role,
    analyticsTimeframe,
    viewingAnalytics,
    viewingCartOrders,
    fetchCartAndOrders,
    fetchAnalytics,
  ]);

  useEffect(() => {
    if (!viewingCartOrders || cartOrderTab !== 'orders' || !showAllRiderOrders) return;
    if (riderOrderFromDate && riderOrderToDate && riderOrderFromDate > riderOrderToDate) {
      riderOrdersRequest.current += 1;
      setRiderOrders([]);
      setRiderOrdersTotal(0);
      setRiderOrdersHasMore(false);
      setRiderOrdersLoading(false);
      return;
    }
    void loadRiderOrdersPage({
      offset: 0,
      fromDate: riderOrderFromDate,
      toDate: riderOrderToDate,
      status: orderFilter,
      search: riderOrderSearch,
    });
    return () => { riderOrdersRequest.current += 1; };
  }, [viewingCartOrders, cartOrderTab, showAllRiderOrders, riderOrderFromDate, riderOrderToDate, orderFilter, riderOrderSearch, loadRiderOrdersPage]);

  const deletionBusy = useRef(false);
  useEffect(()=>{
    let active=true;
    void supabase.rpc('matmove_customer_account_deletion_status').then(({data,error})=>{
      if(!active||error)return;
      if(data&&typeof data.status==='string')setDeleteRequestStatus(data.status);
    });
    return()=>{active=false;};
  },[profile.id]);
  const handleDeleteAccount = async () => {
    if(deletionBusy.current||deleteRequestBusy)return;
    deletionBusy.current=true;setDeleteRequestBusy(true);setDeleteRequestError('');setDeleteRequestNotice('');
    try{
      const receipt=await customerPasscode(profile.id,'verify',deletePin);
      setDeletePin('');
      if(!receipt.ok||receipt.digits<6||receipt.digits>9||receipt.code!=='verified')throw Error(receipt.code==='cooldown'?'Try again in '+receipt.retryAfterSeconds+' seconds.':'Incorrect passcode.');
      const result=await supabase.rpc('matmove_customer_request_account_deletion',{p_reason:'Customer requested account deletion from Account Settings.'});
      if(result.error)throw result.error;
      if(result.data?.success!==true||typeof result.data.status!=='string')throw Error('MatMove did not confirm the deletion request. Check its status before retrying.');
      setDeleteRequestStatus(result.data.status);
      setDeleteRequestNotice(result.data.alreadyRequested?'Your existing account deletion request is already recorded.':'Your account deletion request has been recorded. MatMove will review open trips, orders, wallet balances and payment records before completing the process.');
      setShowDeleteConfirm(false);
    }catch(e){setDeletePin('');setDeleteRequestError(e instanceof Error?e.message:'Passcode verification failed.');}
    finally{deletionBusy.current=false;setDeleteRequestBusy(false);}
  };

  const handleRemoveFromCart = async (
    cartId: string
  ) => {
    await supabase
      .from('cart_items')
      .delete()
      .eq('id', cartId);

    fetchCartAndOrders();
  };

  const [checkoutMerchant, setCheckoutMerchant] = useState('');
  const merchantChoices = [...new Set(cartItems.map(item => String(item.product?.merchant_id || '')).filter(Boolean))];
  const selectedMerchant = merchantChoices.includes(checkoutMerchant) ? checkoutMerchant : merchantChoices[0];
  const checkoutItems = cartItems.filter(item => item.product?.merchant_id === selectedMerchant);
  const checkoutListingsReady = checkoutItems.length>0 && checkoutItems.every(item =>catalogCheckoutAllowed(item.product));


  const filteredRiderOrders = riderOrders.filter(
    order => orderFilter === 'all' ? true : order.status === orderFilter,
  );
  const visibleRiderOrders = showAllRiderOrders ? filteredRiderOrders : filteredRiderOrders.slice(0, 5);

  if (viewingGames) {
    return (
      <Suspense fallback={<CustomerWorkspaceLoading label="Preparing MatMove Games…" />}>
        <ArcadeGames key={profile.id} userId={profile.id} onBack={() => setViewingGames(false)} />
      </Suspense>
    );
  }

  if (viewingAnalytics && (profile.role === 'rider' || profile.role === 'driver')) {
    return (
      <Suspense fallback={<CustomerWorkspaceLoading label="Preparing your activity…" />}>
        <ActivityAnalytics role={profile.role} onBack={() => setViewingAnalytics(false)} />
      </Suspense>
    );
  }

  if (viewingAnalytics && profile.role === 'merchant') {
    return (
      <Suspense fallback={<CustomerWorkspaceLoading label="Preparing business analytics…" />}>
        <MerchantAnalytics userId={profile.id} onBack={() => setViewingAnalytics(false)} />
      </Suspense>
    );
  }

  if (viewingAnalytics) {
    const title =
      profile.role === 'merchant'
        ? 'Business Analytics'
        : profile.role === 'driver'
          ? 'Driving Analytics'
          : 'Rider Activity Analytics';

    const primaryLabel =
      profile.role === 'merchant'
        ? 'Total Revenue'
        : profile.role === 'driver'
          ? 'Take-Home Earnings'
          : 'Total Spent';

    return (
      <div className={showAllRiderOrders ? "mm-history-fullscreen fixed inset-0 z-[10000] overflow-y-auto bg-[#f1f6f4] px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(18px+env(safe-area-inset-top))] sm:px-6" : "max-w-4xl mx-auto px-4 sm:px-6 py-8"}>
        <button
          type="button"
          aria-label="Back to Profile"
          title="Profile"
          onClick={() => setViewingAnalytics(false)}
          className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <ArrowLeft size={19}/>
        </button>

        <div className="flex justify-between items-center mb-6">
          <h1 className="text-3xl font-bold text-slate-900">
            {title}
          </h1>

          <select
            value={analyticsTimeframe}
            onChange={e => setAnalyticsTimeframe(e.target.value as 'daily' | 'weekly' | 'monthly')}
            className="bg-white border border-slate-200 text-sm font-bold p-2.5 rounded-xl outline-none cursor-pointer text-slate-700 shadow-sm"
          >
            <option value="daily">
              Today
            </option>

            <option value="weekly">
              This Week
            </option>

            <option value="monthly">
              This Month
            </option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-slate-900 text-white p-6 rounded-3xl shadow-xl">
            <div className="flex items-center gap-2 text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">
              <DollarSign
                size={16}
                className="text-emerald-400"
              />
              {primaryLabel}
            </div>

            <div className="text-3xl font-bold text-emerald-400">
              SLE{' '}
              {analyticsData.primaryMetric.toFixed(2)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-6 rounded-3xl shadow-sm">
            <div className="flex items-center gap-2 text-slate-500 text-xs font-bold uppercase tracking-wider mb-2">
              <CheckCircle2
                size={16}
                className="text-emerald-600"
              />
              Completed
            </div>

            <div className="text-3xl font-bold text-slate-900">
              {analyticsData.completed}
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-6 rounded-3xl shadow-sm">
            <div className="flex items-center gap-2 text-slate-500 text-xs font-bold uppercase tracking-wider mb-2">
              <AlertCircle
                size={16}
                className="text-amber-500"
              />
              Pending / Active
            </div>

            <div className="text-3xl font-bold text-slate-900">
              {analyticsData.pending}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
          <h3 className="font-bold text-slate-900 text-lg mb-4 flex items-center gap-2">
            <TrendingUp
              size={20}
              className="text-blue-600"
            />
            Summary Breakdown
          </h3>

          <p className="text-sm text-slate-500">
            During this {analyticsTimeframe}{' '}
            period, you processed a total of{' '}
            <strong>
              {analyticsData.totalCount}
            </strong>{' '}
            transactions across the MatMove
            platform.
          </p>
        </div>
      </div>
    );
  }

  if (
    viewingCartOrders &&
    profile.role === 'rider'
  ) {
    const riderOrdersWorkspace = (
      <div className={showAllRiderOrders ? "mm-history-fullscreen fixed inset-0 z-[10000] overflow-y-auto bg-[#f1f6f4] px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(18px+env(safe-area-inset-top))] sm:px-6" : "max-w-4xl mx-auto px-4 sm:px-6 py-8"}>
        <button
          type="button"
          aria-label={showAllRiderOrders ? "Back to recent orders" : "Back to Profile"}
          title={showAllRiderOrders ? "Recent orders" : "Profile"}
          onClick={() => {
            if(showAllRiderOrders){setShowAllRiderOrders(false);setRiderOrderFromDate('');setRiderOrderToDate('');setRiderOrderSearch('');setRiderOrderSearchDraft('');setOrderFilter('all');}
            else setViewingCartOrders(false);
          }}
          className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <ArrowLeft size={19}/>
        </button>

        <h1 className="text-3xl font-bold text-slate-900 mb-6">
          Shop Activity
        </h1>

        <div className="flex bg-slate-200 p-1 rounded-xl mb-6 w-full sm:w-fit">
          <button
            onClick={() =>
              setCartOrderTab('cart')
            }
            className={`flex-1 sm:flex-none px-6 py-2.5 text-sm font-bold rounded-lg transition ${
              cartOrderTab === 'cart'
                ? 'bg-white shadow-sm text-blue-600'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Cart ({cartItems.length})
          </button>

          <button
            onClick={() =>
              setCartOrderTab('orders')
            }
            className={`flex-1 sm:flex-none px-6 py-2.5 text-sm font-bold rounded-lg transition ${
              cartOrderTab === 'orders'
                ? 'bg-white shadow-sm text-blue-600'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Orders ({riderOrdersTotal})
          </button>
        </div>

        {cartOrderTab === 'cart' && (
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
            {cartItems.length === 0 ? (
              <div className="text-center py-10 text-slate-500">
                <ShoppingBag
                  size={48}
                  className="mx-auto mb-4 text-slate-300"
                />

                <p>Your cart is empty.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {cartItems.map(item => (
                  <div
                    key={item.id}
                    className="flex justify-between items-center bg-slate-50 p-4 rounded-xl border border-slate-100"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {item.product?.name}
                      </p>

                      <p className="text-xs text-slate-500 mt-1">
                        Merchant:{' '}
                        {item.product?.merchant?.business_name ||
                          'Merchant'}
                      </p>

                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.product?.is_available===false?'Sold · ':''}{item.product?.currency==='USD'?'USD listing — wallet checkout unavailable · ':''}Qty: {item.quantity || 1}
                        {' • '}
                        {catalogMoney(item.product?.price,item.product?.currency??'SLE')}
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      <p className="font-bold text-orange-600">
                        {catalogMoney(item.product?.price,item.product?.currency??'SLE',item.quantity||1)}
                      </p>

                      <button
                        onClick={() =>
                          handleRemoveFromCart(
                            item.id
                          )
                        }
                        className="text-red-500 p-2 bg-red-50 rounded-lg hover:bg-red-100 transition"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}

                <p className="border-t pt-4 text-sm text-slate-600">Pay one merchant at a time. You can choose product only or optional Freetown delivery at checkout.</p>
              </div>
            )}
          </div>
        )}

        {cartOrderTab === 'cart' && <div className="rounded-2xl border bg-white p-4">
          {merchantChoices.length > 1 && <label className="block font-bold">Choose merchant to pay
            <select value={selectedMerchant || ''} onChange={e => setCheckoutMerchant(e.target.value)} className="mt-2 w-full rounded-xl border p-3">
              {merchantChoices.map(id => <option key={id} value={id}>{cartItems.find(x => x.product?.merchant_id === id)?.product?.merchant?.business_name || cartItems.find(x => x.product?.merchant_id === id)?.product?.merchant?.full_name || `Merchant ${id.slice(0,8)}`}</option>)}
            </select>
          </label>}
          {!checkoutListingsReady&&checkoutItems.length>0&&<p role="alert" className="my-3 text-sm text-amber-900">Remove sold or unsupported-currency products before wallet checkout. No currency conversion is applied.</p>}
          <MerchantCheckout userId={profile.id} initialPhone={profile.phone || profile.phone_number || ''}
            items={checkoutListingsReady ? checkoutItems.map(item => ({productId: item.product?.id || item.product_id || '', quantity: item.quantity || 1})) : []}
            onPaid={async payment => {
              const paidRows = cartItems.filter(row => payment.items.some(item => {
                if (item.productId !== (row.product_id || row.product?.id)) return false;
                const rows = cartItems.filter(x => (x.product_id || x.product?.id) === item.productId);
                return rows.reduce((sum: number, x) => sum + (x.quantity || 1), 0) === item.quantity;
              }));
              if (paidRows.length) {
                const result = await supabase.from('cart_items').delete().eq('rider_id', profile.id).in('id', paidRows.map(x => x.id));
                if (result.error) throw result.error;
              }
              await fetchCartAndOrders();
            }} />
        </div>}

        {cartOrderTab === 'orders' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">My Orders</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {showAllRiderOrders ? 'Your complete customer order history.' : 'Your five most recent customer orders.'}
                </p>
              </div>
              {showAllRiderOrders ? (
                <button type="button" onClick={() => {
                  setShowAllRiderOrders(false);
                  setRiderOrderFromDate('');
                  setRiderOrderToDate('');
                  setRiderOrderSearch('');
                  setRiderOrderSearchDraft('');
                  setOrderFilter('all');
                  void fetchCartAndOrders();
                }} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                  Recent orders <ArrowLeft size={14}/>
                </button>
              ) : (
                <button type="button" onClick={() => setShowAllRiderOrders(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100">
                  View All <ArrowRight size={14}/>
                </button>
              )}
            </div>

            {showAllRiderOrders && <HistoryDateFilter
              fromDate={riderOrderFromDate}
              toDate={riderOrderToDate}
              onFromDateChange={setRiderOrderFromDate}
              onToDateChange={setRiderOrderToDate}
              filteredCount={riderOrders.length}
              totalCount={riderOrdersTotal}
              noun="orders"
            />}

            {showAllRiderOrders && <form onSubmit={event => {
              event.preventDefault();
              setRiderOrderSearch(riderOrderSearchDraft.trim());
            }} className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
              <input
                type="search"
                value={riderOrderSearchDraft}
                onChange={event => setRiderOrderSearchDraft(event.target.value)}
                placeholder="Search product name…"
                aria-label="Search orders by product name"
                className="min-h-10 min-w-[180px] flex-1 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-sky-400"
              />
              <button type="submit" className="min-h-10 rounded-lg bg-slate-900 px-4 text-xs font-bold text-white">Search</button>
            </form>}

            <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
              {(['all', 'pending', 'completed', 'cancelled'] as const).map(status => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={orderFilter === status}
                  onClick={() => setOrderFilter(status)}
                  className={'min-h-9 rounded-lg px-4 py-1.5 text-xs font-bold capitalize transition ' + (orderFilter === status
                    ? status === 'pending' ? 'bg-amber-50 text-amber-800' : status === 'completed' ? 'bg-emerald-50 text-emerald-800' : status === 'cancelled' ? 'bg-slate-100 text-slate-700' : 'bg-sky-50 text-sky-800'
                    : 'text-slate-500 hover:bg-slate-50')}
                >
                  {status === 'all' ? 'All' : status}
                </button>
              ))}
            </div>

            {riderOrdersError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{riderOrdersError}</p>}
            {riderOrdersLoading && riderOrders.length === 0 && <p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Loading your orders…</p>}
            {!riderOrdersLoading && visibleRiderOrders.length === 0 && !riderOrdersError && (
              <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-sm text-slate-500">No orders found for these filters.</p>
            )}

            {visibleRiderOrders.length > 0 && (
              <div className="space-y-3">
                {visibleRiderOrders.map(o => (
                  <article key={o.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md sm:flex-row sm:items-center sm:p-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                        <span className="break-words">{o.product_name}</span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">Qty: {o.quantity || 1}</span>
                      </div>
                      <p className="mt-2 text-sm font-bold">{o.wallet_payment_status === 'paid' ? 'Paid in-app — merchant credited' : 'Payment not confirmed'}</p>
                      {o.wallet_payment_id && <p className="mt-1 break-all text-xs text-slate-500">Payment receipt: {o.wallet_payment_id}</p>}
                      <div className="mt-2 flex items-center gap-1.5 text-sm text-slate-500"><Store size={14}/>{o.merchant?.business_name || o.merchant?.full_name || 'Store Merchant'}</div>
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400"><Clock size={12}/>{o.created_at ? new Date(o.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Freetown' }) : 'Date unavailable'}</div>
                    </div>
                    <div className="flex flex-col items-start text-left sm:items-end sm:text-right">
                      <div className="text-xl font-black text-slate-900">SLE {Number(o.price || 0).toFixed(2)}</div>
                      <span className={'mt-2 inline-block rounded-lg border px-3 py-1 text-[10px] font-bold uppercase tracking-wider ' + (o.status === 'completed'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : o.status === 'cancelled'
                          ? 'border-slate-200 bg-slate-100 text-slate-700'
                          : 'border-amber-200 bg-amber-50 text-amber-700')}>{o.status || 'unknown'}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {showAllRiderOrders && riderOrdersHasMore && !riderOrdersLoading && (
              <div className="flex justify-center">
                <button type="button" onClick={() => void loadRiderOrdersPage({
                  offset: riderOrders.length,
                  fromDate: riderOrderFromDate,
                  toDate: riderOrderToDate,
                  status: orderFilter,
                  search: riderOrderSearch,
                })} className="min-h-11 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
                  Load more orders
                </button>
              </div>
            )}
            {showAllRiderOrders && !riderOrdersHasMore && riderOrders.length > 0 && !riderOrdersLoading && (
              <p className="text-center text-xs text-slate-500">All {riderOrders.length.toLocaleString()} matching orders have been loaded.</p>
            )}
          </section>
        )}
      </div>
    );
    return showAllRiderOrders ? createPortal(riderOrdersWorkspace,document.body) : riderOrdersWorkspace;
  }

  if (viewingWallet) {
    const walletPage = profile.role === 'rider'
      ? <RiderDashboard profile={profile} wallet={wallet} activeSection="wallet" />
      : profile.role === 'driver'
        ? <DriverDashboard profile={profile} wallet={wallet} activeSection="wallet" />
        : <MerchantDashboard profile={profile} wallet={wallet} activeSection="wallet" />;
    return <div className="min-h-screen bg-slate-50 px-4 pb-24 pt-4">
      <div className="mx-auto mb-3 max-w-6xl">
        <button type="button" onClick={() => setViewingWallet(false)} aria-label="Back to Account" title="Account" className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm"><ArrowLeft size={19}/></button>
      </div>
      {walletPage}
    </div>;
  }

  if (activePanel === 'support-media') {
    return <Suspense fallback={<CustomerWorkspaceLoading fullScreen label="Preparing Support Media…"/>}>
      <SupportMediaPage onBack={() => setActivePanel(null)}/>
    </Suspense>;
  }

  if (activePanel === 'notifications') {
    return <section className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
      <button type="button" onClick={() => setActivePanel(null)} aria-label="Back to Account" title="Account" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"><ArrowLeft size={19}/></button>
      <div className="mb-5"><p className="text-xs font-bold uppercase tracking-wider text-emerald-700">MatMove account</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Notifications</h1><p className="mt-1 text-sm text-slate-600">Your MatMove inbox and notification preferences in one place.</p></div>
      <div className="space-y-4">
        <Suspense fallback={<div role="status" className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading your inbox…</div>}>
          <NotificationBell key={`notifications-page:${profile.id}`} userId={profile.id} onNavigate={onNavigate} variant="page"/>
        </Suspense>
        <Suspense fallback={<div role="status" className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading notification preferences…</div>}>
          <NotificationPreferences key={`notification-preferences-page:${profile.id}`} userId={profile.id}/>
        </Suspense>
      </div>
    </section>;
  }

  if (activePanel === 'security') {
    return <section className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6" aria-labelledby="mm-security-page-title">
      <button type="button" onClick={() => setActivePanel(null)} aria-label="Back to Account" title="Account" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"><ArrowLeft size={19}/></button>
      <div className="mb-5"><p className="text-xs font-bold uppercase tracking-wider text-emerald-700">MatMove account</p><h1 id="mm-security-page-title" className="mt-1 text-2xl font-bold text-slate-900">Security</h1><p className="mt-1 text-sm text-slate-600">Choose how you protect access to the MatMove app on this device.</p></div>
      <div className="mm-security-page space-y-4">
        <Suspense fallback={<div role="status" className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading security settings…</div>}>
          <CustomerAppSecurity key={`security:${profile.id}`} userId={profile.id}/>
        </Suspense>
        <Suspense fallback={<div role="status" className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading biometric settings…</div>}>
          <PasskeySecurity key={profile.id} userId={profile.id}/>
        </Suspense>
      </div>
    </section>;
  }

  if (activePanel === 'profile') {
    return (
      <section className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
        <button type="button" onClick={() => setActivePanel(null)} aria-label="Back to Account" title="Account" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50">
          <ArrowLeft size={19}/>
        </button>
        <h1 className="mb-4 text-2xl font-bold text-slate-900">Profile</h1>
        <AccountProfile key={profile.id} userId={profile.id} showPasskey={false}/>
        <section aria-labelledby="mm-verified-details-title" className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="mm-verified-details-title" className="font-bold text-slate-900">Account & verified details</h2>
            {profile.kyc_status === 'approved' && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800"><LockKeyhole size={13}/> Verified · Locked</span>}
          </div>
          <p className="mt-1 text-sm text-slate-500">Your registered contact information and legal identity are managed separately from your display name and profile photo.</p>
          <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-500">Legal name</dt><dd className="mt-1 break-words text-sm font-semibold text-slate-900">{profile.full_name?.trim() || [profile.first_name,profile.last_name].filter(Boolean).join(' ') || 'Not supplied'}</dd></div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-500">Email address</dt><dd className="mt-1 break-all text-sm font-semibold text-slate-900">{profile.email || 'Not supplied'}</dd></div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-500">Phone number</dt><dd className="mt-1 break-words text-sm font-semibold text-slate-900">{profile.phone || profile.phone_number || 'Not supplied'}</dd></div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-500">Verification status</dt><dd className="mt-1 text-sm font-semibold capitalize text-slate-900">{String(profile.kyc_status || 'not_started').replace(/_/g,' ')}</dd></div>
          </dl>
          {profile.kyc_status === 'approved'
            ? <p className="mt-3 text-xs leading-5 text-slate-500">These verified details are read-only. Contact MatMove Support if an approved identity or contact detail needs correction.</p>
            : <button type="button" onClick={resumeVerification} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">Continue verification <ArrowRight size={16}/></button>}
        </section>
      </section>
    );
  }

  if (activePanel === 'safety') {
    return <Suspense fallback={<div role="status" className="p-6 text-sm text-slate-500">Opening Safety & Emergency…</div>}><SafetyEmergency userId={profile.id} role={profile.role} onBack={() => setActivePanel(null)}/></Suspense>;
  }

  if (activePanel === 'appearance') {
    const options: {id: CustomerAppearanceMode; title: string; description: string; Icon: typeof Sun}[] = [
      {id:'light',title:'Light',description:'Bright, clean MatMove surfaces',Icon:Sun},
      {id:'dark',title:'Dark',description:'A calm, low-light appearance',Icon:Moon},
      {id:'system',title:'System',description:'Follow this device appearance automatically',Icon:Monitor},
    ];
    return <section className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6" aria-labelledby="mm-appearance-title">
      <button type="button" onClick={() => setActivePanel(null)} aria-label="Back to Account" title="Account" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm"><ArrowLeft size={19}/></button>
      <p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-700">MatMove personalization</p>
      <h1 id="mm-appearance-title" className="mt-1 text-2xl font-bold text-slate-900">Appearance</h1>
      <p className="mt-2 text-sm text-slate-600">Choose how MatMove looks across your Rider, Driver or Merchant workspace on this device.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {options.map(({id,title,description,Icon}) => <button key={id} type="button" aria-pressed={mode===id} onClick={() => setMode(id)} className={`mm-appearance-option flex min-h-36 flex-col items-start gap-3 rounded-2xl bg-white p-4 text-left shadow-sm transition ${mode===id?'is-selected':''}`}>
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Icon size={21}/></span>
          <span className="block"><b className="block text-sm text-slate-900">{title}</b><small className="mt-1 block text-xs leading-5 text-slate-500">{description}</small></span>
          <span className="mt-auto text-xs font-bold text-emerald-700">{mode===id?'Selected':'Choose '+title}</span>
        </button>)}
      </div>
      <p role="status" className="mt-4 rounded-2xl bg-slate-100 p-3 text-xs text-slate-600">MatMove is currently using {resolvedMode} mode. Your preference is saved on this device; account-wide syncing can be added after the settings schema is reviewed.</p>
    </section>;
  }

  if (activePanel === 'invite') {
    return <section className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
      <button type="button" onClick={() => setActivePanel(null)} aria-label="Back to Account" title="Account" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm"><ArrowLeft size={19}/></button>
      <h1 className="mb-4 text-2xl font-bold text-slate-900">Invite & Earn</h1>
      <InviteEarn key={`referrals:${profile.id}`} userId={profile.id}/>
    </section>;
  }

  if (activePanel === 'policy') {
    return <section className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
      <button type="button" onClick={() => setActivePanel(null)} aria-label="Back to Account" title="Account" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm"><ArrowLeft size={19}/></button>
      <h1 className="mb-4 text-2xl font-bold text-slate-900">Safety & Compliance</h1>
      <AccountPolicy />
    </section>;
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
      <button type="button" onClick={onBack} aria-label="Back to portal" title="Portal" className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"><ArrowLeft size={19}/></button>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-wider text-emerald-700">MatMove account</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Account & Profile</h1></div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={onLock} aria-label="Lock app" title="Lock app" className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"><LockKeyhole size={18}/></button>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => setViewingWallet(true)} className="mm-account-link"><span className="mm-account-link-icon bg-emerald-50 text-emerald-700"><Wallet size={19}/></span><span className="min-w-0 flex-1"><b>Wallet & payments</b><small>Balances, transactions, top-ups and transfers</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={onServices} aria-label="Open services" className="mm-account-link mm-account-link-compact"><span className="mm-account-link-icon bg-slate-100 text-slate-700"><Store size={17}/></span><span className="min-w-0 flex-1"><b>Services</b><small>Open MatMove services</small></span><ArrowRight size={17}/></button>
      </div>

      <div className="mb-3 overflow-hidden rounded-2xl bg-white shadow-sm">
        <button type="button" onClick={() => setActivePanel('security')} className="mm-account-row w-full text-left"><span className="mm-account-link-icon bg-emerald-50 text-emerald-800"><LockKeyhole size={19}/></span><span className="min-w-0 flex-1"><b>Security</b><small>App passcode, Face ID and fingerprint</small></span><ArrowRight size={18}/></button>
      </div>
      <div className="mb-3 overflow-hidden rounded-2xl bg-white shadow-sm">
        <button type="button" onClick={() => setActivePanel('safety')} className="mm-account-row w-full text-left"><span className="mm-account-link-icon bg-rose-50 text-rose-700"><ShieldAlert size={19}/></span><span className="min-w-0 flex-1"><b>Safety & Emergency</b><small>Call MatMove, chat with Support or report an incident</small></span><ArrowRight size={18}/></button>
      </div>
      <div className="mb-4 overflow-hidden rounded-2xl bg-white shadow-sm">
        <Suspense fallback={<div className="mm-account-row text-sm text-slate-500">Loading notifications…</div>}>
          <NotificationBell key={`account-notifications:${profile.id}`} userId={profile.id} variant="account" onNavigate={onNavigate} onOpenPage={()=>setActivePanel('notifications')}/>
        </Suspense>
      </div>
      <div className="mb-4 overflow-hidden rounded-2xl bg-white shadow-sm divide-y divide-slate-100">
        <button type="button" onClick={() => setActivePanel('appearance')} className="mm-account-row"><span className="mm-account-link-icon bg-sky-50 text-sky-700"><Sun size={19}/></span><span className="min-w-0 flex-1"><b>Appearance</b><small>Light, dark or follow your device</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={() => navigate('/select-role')} className="mm-account-row"><span className="mm-account-link-icon bg-emerald-50 text-emerald-700"><Users size={19}/></span><span className="min-w-0 flex-1"><b>Manage roles & services</b><small>Switch between approved Rider, Driver and Merchant access or apply for another role</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={() => setActivePanel('profile')} className="mm-account-row"><span className="mm-account-link-icon bg-blue-50 text-blue-700"><UserCircle size={19}/></span><span className="min-w-0 flex-1"><b>Profile & personal details</b><small>Profile photo, display name, email, phone and verified identity</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={() => setActivePanel('support-media')} className="mm-account-row"><span className="mm-account-link-icon bg-sky-50 text-sky-700"><Globe size={19}/></span><span className="min-w-0 flex-1"><b>Support Media</b><small>WhatsApp, Instagram and official MatMove channels</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={() => setActivePanel('invite')} className="mm-account-row"><span className="mm-account-link-icon bg-amber-50 text-amber-700"><Gift size={19}/></span><span className="min-w-0 flex-1"><b>Invite & Earn</b><small>Your referral code, friends and rewards</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={() => setActivePanel('policy')} className="mm-account-row"><span className="mm-account-link-icon bg-orange-50 text-orange-700"><ShieldAlert size={19}/></span><span className="min-w-0 flex-1"><b>Safety & Compliance</b><small>MatMove safety rules and user policy</small></span><ArrowRight size={18}/></button>
        <button type="button" onClick={() => setViewingAnalytics(true)} className="mm-account-row"><span className="mm-account-link-icon bg-violet-50 text-violet-700"><BarChart2 size={19}/></span><span className="min-w-0 flex-1"><b>{profile.role === 'merchant' ? 'Business Analytics' : profile.role === 'driver' ? 'Driving Analytics' : 'Rider Analytics'}</b><small>Performance, activity and reports</small></span><ArrowRight size={18}/></button>
        {profile.role === 'rider' && <button type="button" onClick={() => setViewingCartOrders(true)} className="mm-account-row"><span className="mm-account-link-icon bg-sky-50 text-sky-700"><ShoppingCart size={19}/></span><span className="min-w-0 flex-1"><b>My Cart & Orders</b><small>{cartItems.length} items in cart · {riderOrdersTotal} orders</small></span><ArrowRight size={18}/></button>}
      </div>

      <button type="button" onClick={() => setViewingGames(true)} className="mb-4 flex w-full items-center gap-3 rounded-2xl border border-amber-300 bg-gradient-to-r from-purple-950 to-slate-950 p-4 text-left text-white">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-amber-300"><Gift size={20}/></span><span className="min-w-0 flex-1"><b className="block text-sm text-amber-300">Games — Spin & Win</b><small className="mt-1 block text-xs text-slate-300">Choose a fee · Six segments · One possible free bonus · 18+</small></span><ArrowRight size={18} className="text-amber-300"/>
      </button>



      <section className="mb-4 rounded-2xl border border-red-100 bg-white p-4">
        <h2 className="mb-2 flex items-center gap-2 font-bold text-red-600"><ShieldAlert size={18}/>Danger Zone</h2>
        <p className="mb-3 text-sm text-slate-600">Request account closure securely. MatMove checks for unsettled wallet funds, active trips, orders and pending payments first. Your login and historical financial records are not erased automatically.</p>
        {deleteRequestStatus&&deleteRequestStatus!=='rejected'&&<p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Deletion request status: <b>{deleteRequestStatus.replace('_',' ')}</b>. Your account remains available while the request is reviewed.</p>}
        {deleteRequestNotice&&<p role="status" className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{deleteRequestNotice}</p>}
        {deleteRequestError&&<p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{deleteRequestError}</p>}
        {!showDeleteConfirm ? <button disabled={deleteRequestStatus==='requested'||deleteRequestStatus==='under_review'||deleteRequestBusy} onClick={() => {setDeleteRequestError('');setShowDeleteConfirm(true);}} className="min-h-11 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-700 disabled:opacity-50">{deleteRequestStatus==='requested'||deleteRequestStatus==='under_review'?'Deletion request already submitted':'Request Account Deletion'}</button> : <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="mb-3 text-sm font-bold text-red-800">Enter your 6–9 digit passcode to confirm the deletion request. This submits a request for review; it does not instantly erase your account.</p>
          <div className="flex flex-wrap gap-2"><input type="password" maxLength={9} inputMode="numeric" autoComplete="off" value={deletePin} onChange={e => setDeletePin(e.target.value.replace(/[^0-9]/g,'').slice(0,9))} className="min-h-11 w-32 rounded-lg border border-red-300 bg-white p-2 text-center text-lg tracking-widest"/><button onClick={handleDeleteAccount} disabled={deleteRequestBusy||deletePin.length<6||deletePin.length>9} className="min-h-11 rounded-lg bg-red-600 px-4 font-bold text-white disabled:opacity-50">{deleteRequestBusy?'Submitting…':'Submit deletion request'}</button></div>
          <button onClick={() => {setShowDeleteConfirm(false);setDeletePin('');}} className="mt-2 min-h-10 text-xs font-bold text-slate-500">Cancel</button>
        </div>}
      </section>

      <button onClick={onLogout} disabled={loggingOut} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 sm:w-auto"><LogOut size={18}/>{loggingOut?'Signing out…':'Log out of MatMove'}</button>
    </div>
  );
}

function PortalNavigation({ activeSection, onNavigate, role }: { activeSection: PortalSection; onNavigate: (section: PortalSection) => void; role: CustomerRole }) {
  const first = role === 'driver'
    ? { id: 'ride', section: 'ride' as PortalSection, label: 'Ride', icon: Navigation }
    : { id: 'home', section: 'home' as PortalSection, label: 'Home', icon: Home };
  const tabs = [
    first,
    { id: 'trips', section: 'trips' as PortalSection, label: 'Trip', icon: Clock },
    { id: 'services', section: 'services' as PortalSection, label: 'Services', icon: ShoppingBag },
    { id: 'wallet', section: 'wallet' as PortalSection, label: 'Wallet', icon: Wallet },
  ] as const;
  const activeId = activeSection === 'wallet' ? 'wallet'
    : activeSection === 'trips' || activeSection === 'delivery' ? 'trips'
    : activeSection === 'services' || activeSection === 'shop' || activeSection === 'inventory' ? 'services'
    : role === 'driver' ? 'ride' : 'home';
  return <nav className="mm-portal-nav" aria-label="Main navigation">
    <div className="mm-portal-nav-inner">
      {tabs.map(item => {
        const Icon = item.icon;
        const active = activeId === item.id;
        return <button key={item.id} type="button" aria-label={item.label} aria-current={active ? 'page' : undefined} onClick={() => onNavigate(item.section)}>
          <span className="mm-portal-nav-icon"><Icon size={20} strokeWidth={active ? 2.45 : 2}/></span>
          <span className="mm-portal-nav-label">{item.label}</span>
        </button>;
      })}
    </div>
  </nav>;
}

function CustomerPortal() {
  const {
    session,
    loading,
  } = useAuth();

  if (loading) return <CustomerWorkspaceLoading fullScreen label="Securely reconnecting your account…"/>;

  if (!session) {
    return (
      <Navigate
        to="/login?returnTo=customer"
        replace
      />
    );
  }

  if (!session.activeRole || !session.roles.includes(session.activeRole) || !session.user.phone) return <Navigate to="/select-role" replace />;
  return <PortalApp />;
}

function OnboardingGuard({ children, needsRole = true }: { children: React.ReactNode; needsRole?: boolean }) {
  const { session, loading, authError, refreshSession, signOut } = useAuth();
  const location = useLocation();
  if (loading) return <CustomerWorkspaceLoading fullScreen label="Syncing your account and onboarding progress…"/>;
  if (authError) return <div className="p-8"><p role="alert">{authError}</p><button className="primary-button mt-4" onClick={() => void refreshSession().catch(() => {})}>Retry</button><button className="ml-4" onClick={() => void signOut()}>Sign out</button></div>;
  if (!session) return <Navigate to="/login" replace />;
  if (needsRole && (!session.roles.length || !session.user.phone)) return <Navigate to="/select-role" replace />;
  const stored = sessionStorage.getItem('ob_role');
  if (!(stored === 'rider' || stored === 'driver' || stored === 'merchant') || !session.roles.includes(stored)) {
    if (session.activeRole && session.roles.includes(session.activeRole)) sessionStorage.setItem('ob_role', session.activeRole);
    else if (session.roles[0]) sessionStorage.setItem('ob_role', session.roles[0]);
  }
  const finished = ['/onboarding/submitted','/verification'].includes(location.pathname);
  if (!needsRole && session.kycStatus === 'approved') return <Navigate to={'/customer/' + (session.activeRole || session.roles[0])} replace />;
  if (needsRole && !finished) return <KycWorkspace>{children}</KycWorkspace>;
  return <>{children}</>;
}

function MatMoveStartupSplash() {
  return (
    <main className="mm-startup-splash" role="status" aria-label="Starting MatMove">
      <div className="mm-startup-orb mm-startup-orb-one" aria-hidden="true"/>
      <div className="mm-startup-orb mm-startup-orb-two" aria-hidden="true"/>
      <div className="mm-startup-card">
        <div className="mm-startup-logo-frame">
          <img src="/logo.jpg" alt="MatMove" className="mm-startup-logo"/>
        </div>
        <p className="mm-startup-wordmark">MATMOVE</p>
        <p className="mm-startup-caption">Your everyday, connected</p>
        <div className="mm-startup-progress" aria-hidden="true"><span/></div>
      </div>
    </main>
  );
}

export default function App() {
  const [showStartupSplash, setShowStartupSplash] = useState(true);
  useEffect(() => {
    const splashTimer = window.setTimeout(() => setShowStartupSplash(false), 2000);
    return () => window.clearTimeout(splashTimer);
  }, []);
  if (showStartupSplash) return <MatMoveStartupSplash/>;
  return (
    <Suspense fallback={<CustomerWorkspaceLoading fullScreen label="Preparing the MatMove app…"/>}>
    <Routes>
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/pay/complete" element={<ReceivePaymentCompletePage />} />
      <Route path="/pay/:slug" element={<ReceivePayLinkPage />} />
      <Route
        path="/"
        element={<LandingPage />}
      />

      <Route
        path="/login"
        element={<LoginPage />}
      />

      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/forgot-passcode" element={<ForgotPasscodePage />} />

      <Route
        path="/signup"
        element={<SignupPage />}
      />

      <Route
        path="/reset-password"
        element={<UpdatePassword mode="password" />}
      />

      <Route
        path="/reset-passcode"
        element={<UpdatePassword mode="passcode" />}
      />

      <Route
        path="/select-role"
        element={<OnboardingGuard needsRole={false}><RoleSelectionPage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/personal"
        element={<OnboardingGuard><PersonalInfoPage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/identity"
        element={<OnboardingGuard><IdentityPage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/documents"
        element={<OnboardingGuard><DocumentsPage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/selfie"
        element={<OnboardingGuard><SelfiePage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/vehicle"
        element={<OnboardingGuard><VehicleSelectionPage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/review"
        element={<OnboardingGuard><ReviewPage /></OnboardingGuard>}
      />

      <Route
        path="/onboarding/submitted"
        element={<OnboardingGuard><SubmittedPage /></OnboardingGuard>}
      />

      <Route
        path="/verification"
        element={<OnboardingGuard><VerificationPage /></OnboardingGuard>}
      />

      <Route
        path="/customer/*"
        element={<CustomerPortal />}
      />

      <Route
        path="/customer/rider/*"
        element={<CustomerPortal />}
      />

      <Route
        path="/customer/driver/*"
        element={<CustomerPortal />}
      />

      <Route
        path="/customer/merchant/*"
        element={<CustomerPortal />}
      />

      <Route
        path="*"
        element={
          <Navigate
            to="/"
            replace
          />
        }
      />
    </Routes>
    </Suspense>
  );
}
