
import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AuthSession, UserRole, KycStatus } from '@/types';
import * as auth from '@/services/authService';
import { supabase } from '@/lib/supabase';
import { customerRideDestination } from '@/services/rideEntryRouting.js';

interface AuthContextValue {
  session: AuthSession | null;
  loading: boolean;
  authError: string;
  refreshSession: () => Promise<AuthSession | null>;
  signUp: (email: string, phone: string, password: string) => Promise<auth.CustomerSignupResult>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithPasskey: () => Promise<void>;
  signOut: () => Promise<void>;
  saveAccount: (role: UserRole, phone: string) => Promise<AuthSession>;
  setRoles: (roles: UserRole[]) => Promise<void>;
  setActiveRole: (role: UserRole) => Promise<AuthSession>;
  completeKyc: (status: KycStatus) => Promise<void>;
  submitKycForReview: () => Promise<void>;
  resubmitKycForReview: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);
export function customerPath(session: AuthSession): string {
  const active = session.activeRole && session.roles.includes(session.activeRole)
    ? session.activeRole : session.roles.length === 1 ? session.roles[0] : null;
  return active && session.user.phone ? `/customer/${active}` : '/select-role';
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const revision = useRef(0);
  const navigate = useNavigate();
  const location = useLocation();
  const postAuthDestination = (current: AuthSession) => {
    let requestedRide = new URLSearchParams(location.search).get('next') === 'ride';
    try {
      if (localStorage.getItem('matmove:post-auth-section') === 'ride') requestedRide = true;
      if (requestedRide) localStorage.removeItem('matmove:post-auth-section');
    } catch { /* The sign-in query still preserves the selected booking destination. */ }
    return requestedRide ? customerRideDestination(current) : customerPath(current);
  };
  const refreshSession = useCallback(async () => {
    const version = ++revision.current;
    try {
      const current = await auth.getCustomerSession();
      if (version === revision.current) { setSession(current); setAuthError(''); }
      return current;
    } catch (error) {
      if (version === revision.current) { setSession(null); setAuthError(error instanceof Error ? error.message : 'Unable to load your account.'); }
      throw error;
    }
  }, []);
  useEffect(() => {
    let mounted = true;
    const restore = () => {
      if (!mounted) return;
      void refreshSession().catch(() => {}).finally(() => { if (mounted) setLoading(false); });
    };
    restore();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, current) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' || !current) {
        revision.current++; setSession(null); setLoading(false); auth.scopeOnboardingDraft(null);
      } else { setTimeout(restore, 0); }
    });
    return () => { mounted = false; revision.current++; subscription.unsubscribe(); };
  }, [refreshSession]);
  const signUp = async (email: string, phone: string, password: string): Promise<auth.CustomerSignupResult> => {
    const result = await auth.signUp(email, phone, password);
    if (result.status === 'authenticated') {
      setSession(result.session);
      navigate(postAuthDestination(result.session));
    }
    return result;
  };
  const signIn = async (email: string, password: string) => {
    const current = await auth.signIn(email, password); setSession(current); navigate(postAuthDestination(current));
  };
  const signInWithPasskey = async () => {
    const { error } = await supabase.auth.signInWithPasskey();
    if (error) throw error;
    const current = await auth.getCustomerSession();
    if (!current) throw new Error('Passkey authentication was not confirmed. Use your existing sign-in method.');
    setSession(current);
    navigate(postAuthDestination(current));
  };
  const signOut = async () => { await auth.signOut(); revision.current++; setSession(null); navigate('/'); };
  const saveAccount = async (role: UserRole, phone: string) => {
    const current = await auth.saveCustomerAccount(role, phone); setSession(current); return current;
  };
  const setRoles = async (roles: UserRole[]) => {
    if (!session || !roles.length) throw new Error('Choose at least one customer account type.');
    for (const role of roles) await saveAccount(role, session.user.phone);
  };
  const setActiveRole = async (role: UserRole): Promise<AuthSession> => {
    // Read the latest server-confirmed role list before switching. This also
    // covers a role added immediately before this call, when React state may
    // not yet have committed the updated session to this render.
    const latest = await auth.getCustomerSession();
    if (!latest?.user.id || !latest.roles.includes(role)) throw new Error('This role is not linked to your MatMove account.');
    const {error} = await supabase.rpc('matmove_set_active_customer_role', {p_role: role});
    if (error) throw new Error(error.message);
    const current = await refreshSession();
    if (!current || current.activeRole !== role) throw new Error('Role switch was not confirmed. Please refresh your account.');
    return current;
  };
  const completeKyc = async (_status: KycStatus) => { await refreshSession(); };
  const submitKycForReview = async () => { navigate('/onboarding/review'); };
  const resubmitKycForReview = async () => {
    const target = session?.activeRole || session?.roles[0];
    if (!target) { navigate('/select-role'); return; }
    sessionStorage.setItem('ob_role', target); navigate('/onboarding/personal');
  };
  return <AuthContext.Provider value={{ session, loading, authError, refreshSession, signUp, signIn, signInWithPasskey, signOut,
    saveAccount, setRoles, setActiveRole, completeKyc, submitKycForReview, resubmitKycForReview, resetPassword: auth.resetPassword }}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
