
import {normalizeReferralCode,prepareReferralSignup} from '@/services/referralSignup';

import { useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { CarFront, ArrowRight, Mail, Lock, Phone, Eye, EyeOff, ShieldCheck, Zap, Fingerprint } from 'lucide-react';
import { AuthShell, AuthFormCard, AuthBackButton } from '@/components/AuthShell';
import { useAuth, customerPath } from '@/context/AuthContext';
import { signInWithGoogle, resendSignupConfirmation } from '@/services/authService';
import { supabase } from '@/lib/supabase';
import { hasVerifiedPasswordRecovery } from '@/services/authRecoveryState';

export function LoginPage() {
  const { signIn, signInWithPasskey, loading, authError } = useAuth();
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(() => new URLSearchParams(location.search).get('email') || '');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const existingAccountNotice = new URLSearchParams(location.search).get('notice') === 'existing-account';
  const passkeySupported = typeof window !== 'undefined' && window.isSecureContext && typeof window.PublicKeyCredential !== 'undefined' && !!navigator.credentials;

  const handlePasskeySignIn = async () => {
    if (!passkeySupported || passkeyBusy || busy || loading) return;
    setPasskeyBusy(true); setError('');
    try { await signInWithPasskey(); }
    catch (err: any) {
      const message = err?.code === 'passkey_disabled' || /passkey_disabled/i.test(err?.message || '') ? 'Passkey sign-in is not enabled for MatMove yet. Use your password or Google sign-in instead.' : err?.name === 'AbortError' || err?.name === 'NotAllowedError' ? 'Passkey sign-in was cancelled or not completed. You can sign in with your password instead.' : (err?.message || 'Passkey sign-in could not be completed. Use your password or Google sign-in.');
      setError(message);
    } finally { setPasskeyBusy(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) { setError('Please enter your email and password.'); return; }
    setError('');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err: any) {
      setError(err.message || 'Failed to sign in. Please check your credentials.');
    } finally { setBusy(false); }
  };

  return (
    <AuthShell>
      <AuthBackButton label="Back to welcome" onClick={() => navigate('/')} />
      <AuthFormCard title="Sign in" subtitle="Welcome back. Let's get you moving.">
        {existingAccountNotice && <p role="status" className="mb-4 rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm leading-5 text-sky-900">Continue with the sign-in method already connected to your MatMove account. You can use your password, Google sign-in or a registered passkey.</p>}
        <GoogleButton disabled={busy || loading || passkeyBusy} />
        <div className="my-4 flex items-center gap-3 text-xs font-semibold text-slate-400"><span className="h-px flex-1 bg-slate-200"/><span>OR USE YOUR DEVICE</span><span className="h-px flex-1 bg-slate-200"/></div>
        {passkeySupported ? <button type="button" onClick={() => void handlePasskeySignIn()} disabled={passkeyBusy || busy || loading} className="mb-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"><Fingerprint size={19}/>{passkeyBusy ? 'Waiting for device verification…' : 'Sign in with a passkey'}</button> : <p className="mb-5 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Passkey sign-in is not available in this browser or connection. Use your password or Google sign-in instead.</p>}
        {authError && <p role="alert" className="mb-4 text-red-700">{authError}</p>}
        <form onSubmit={handleSubmit} className="auth-form">
          <label className="field"><span>Email address</span>
            <div className="input-field"><Mail size={17} /><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" /></div>
          </label>
          
          <label className="field">
            <span>Password</span>
            <div className="input-field">
              <Lock size={17} />
              <input type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              <button type="button" className="input-toggle absolute right-4 top-3.5 text-slate-400" onClick={() => setShowPass(!showPass)}>
                {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          
          <div className="flex flex-wrap items-center justify-between gap-3 -mt-2">
            <button type="button" onClick={() => navigate('/forgot-password', { state: { email } })} className="min-h-10 text-sm font-semibold text-[#184f9a] hover:underline">Forgot password?</button>
          </div>
          {error && <div role="alert" className="p-3 bg-red-50 text-red-600 text-sm font-medium rounded-lg border border-red-100">{error}</div>}
          <button className="primary-button full-button" type="submit" disabled={loading || busy}>
            {loading || busy ? <Zap size={17} className="animate-pulse" /> : null}
            {loading || busy ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
        <p className="mt-6 text-center text-slate-600 text-sm">Don't have an account? <button className="font-semibold text-[#184f9a] hover:underline" onClick={() => navigate(new URLSearchParams(location.search).get('next') === 'ride' ? '/signup?next=ride' : '/signup')}>Create one</button></p>
      </AuthFormCard>
    </AuthShell>
  );
}

export function SignupPage() {
  const { signUp, loading } = useAuth();
  const [referral,setReferral]=useState(()=>{try{return new URLSearchParams(window.location.search).get('ref')||'';}catch{return '';}});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [existingAccount, setExistingAccount] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const navigate = useNavigate();
  const returnToRide = new URLSearchParams(window.location.search).get('next') === 'ride';
  const [email, setEmail] = useState(() => { try { return new URLSearchParams(window.location.search).get('email') || ''; } catch { return ''; } });
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !phone || !password) { setError('All fields are required.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setError('');
    setNotice('');
    setExistingAccount(false);
    setBusy(true);
    try {
      prepareReferralSignup(referral,'email',email);
      const result = await signUp(email, phone, password);
      if (result.status === 'confirmation_pending') {
        setNotice('Open the confirmation link in the newest MatMove email. We will return you to MatMove automatically to choose your account type and finish setting up your profile. No second sign-in is needed.');
      } else if (result.status === 'existing_account') {
        try { sessionStorage.removeItem('matmove-referral-signup:v1'); } catch { /* Optional referral state must not block sign-in. */ }
        setExistingAccount(true);
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred during sign up. Please try again.');
    } finally { setBusy(false); }
  };

  const handleResendConfirmation = async () => {
    if (resendBusy) return;
    if (!email.trim()) { setError('Enter your email address first.'); return; }
    setResendBusy(true);
    setError('');
    try {
      await resendSignupConfirmation(email);
      setNotice('A fresh confirmation email has been sent. Open the newest MatMove email to finish creating your account.');
    } catch (err: any) {
      setError(err?.message || 'MatMove could not resend the confirmation email. Check the address and try again.');
    } finally {
      setResendBusy(false);
    }
  };

  return (
    <AuthShell>
      <AuthBackButton label="Back to welcome" onClick={() => navigate('/')} />
      <AuthFormCard title="Create your account" subtitle="Join MatMove in just a few steps.">
        <label className="mb-4 block text-sm font-semibold">Referral code (optional)<input aria-label="Signup referral code" value={referral} maxLength={30} autoComplete="off" onChange={e=>setReferral(e.target.value.toUpperCase())} placeholder="MM…" className="mt-1 min-h-11 w-full rounded-xl border p-3 text-base"/><span className="mt-1 block text-xs font-normal text-slate-500">Use a friend’s code when creating a new account. Rewards require verification and an active campaign.</span></label>{referral&&<button type="button" onClick={()=>setReferral('')} className="mb-3 min-h-11 text-sm font-semibold underline">Remove referral code</button>}
        <GoogleButton disabled={busy || loading} referral={referral}/>
        {existingAccount && <div role="status" aria-live="polite" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sky-950"><p className="text-sm font-semibold">Use your existing MatMove account.</p><p className="mt-1 text-sm">MatMove could not start a second account with this email. Your existing wallet, rides and saved verification remain linked to the original account.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => navigate(`/login?email=${encodeURIComponent(email.trim().toLowerCase())}&notice=existing-account${returnToRide ? '&next=ride' : ''}`)} className="min-h-10 rounded-lg bg-sky-900 px-4 text-sm font-bold text-white">Continue to sign in</button><button type="button" onClick={() => navigate('/forgot-password', { state: { email } })} className="min-h-10 rounded-lg border border-sky-300 bg-white px-4 text-sm font-bold text-sky-900">Reset password</button></div></div>}
        {notice && <div role="status" aria-live="polite" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"><p>{notice}</p><button type="button" onClick={() => void handleResendConfirmation()} disabled={resendBusy || !email.trim()} className="mt-3 min-h-10 rounded-lg border border-emerald-300 bg-white px-3 text-sm font-bold text-emerald-900 disabled:opacity-50">{resendBusy ? 'Sending confirmation…' : 'Resend confirmation email'}</button></div>}
        <form onSubmit={handleSubmit} className="auth-form">
          <label className="field"><span>Email address</span>
            <div className="input-field"><Mail size={17} /><input type="email" required autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); setExistingAccount(false); setNotice(''); }} placeholder="you@email.com" /></div>
          </label>
          <label className="field"><span>Phone number</span>
            <div className="input-field"><Phone size={17} /><input type="tel" required autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+232 76 000 000 or +1 202 555 0100" /></div><span className="mt-1 block text-xs font-normal text-slate-500">Use your international mobile number with its country calling code. Spaces are optional.</span>
          </label>
          <label className="field"><span>Password</span>
            <div className="input-field">
              <Lock size={17} />
              <input type={showPass ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
              <button type="button" className="input-toggle absolute right-4 top-3.5 text-slate-400" onClick={() => setShowPass(!showPass)}>
                {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          <label className="field"><span>Confirm password</span>
            <div className="input-field"><Lock size={17} /><input type={showPass ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Re-enter password" /></div>
          </label>
          {error && <div className="p-3 bg-red-50 text-red-600 text-sm font-medium rounded-lg border border-red-100">{error}</div>}
          <button className="primary-button full-button" type="submit" disabled={loading || busy}>
            {loading || busy ? 'Creating account...' : 'Continue'} <ArrowRight size={17} />
          </button>
        </form>
        <p className="mt-6 text-center text-slate-600 text-sm">Already have an account? <button className="font-semibold text-[#184f9a] hover:underline" onClick={() => navigate('/login')}>Sign in</button></p>
      </AuthFormCard>
    </AuthShell>
  );
}
function GoogleButton({ disabled, referral }: { disabled: boolean;referral?:string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const startGoogleAuth = () => {
    if (disabled || busy) return;
    try {
      if (referral !== undefined) prepareReferralSignup(normalizeReferralCode(referral), 'google');
    } catch (err: any) {
      setError(err?.message || 'The referral code could not be applied.');
      return;
    }
    setBusy(true);
    setError('');
    void signInWithGoogle().catch((err: any) => {
      setError(err?.message || 'Google sign-in is unavailable. Try email sign-in.');
      setBusy(false);
    });
  };
  return (
    <div className="mb-5">
      <button
        type="button"
        disabled={disabled || busy}
        aria-label="Continue with Google"
        onClick={startGoogleAuth}
        className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#184f9a] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0" focusable="false">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 37.97 46.98 31.84 46.98 24.55Z"/>
          <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56l7.98-6.19Z"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.14 1.45-4.88 2.3-8.17 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
        </svg>
        <span>{busy ? 'Opening Google…' : 'Continue with Google'}</span>
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function AuthCallbackPage() {
  const { refreshSession } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const navigateAfterCustomerAuth = useCallback((current: Parameters<typeof customerPath>[0]) => {
    let requestedRide = false;
    try {
      requestedRide = localStorage.getItem('matmove:post-auth-section') === 'ride';
      if (requestedRide) localStorage.removeItem('matmove:post-auth-section');
    } catch { /* Normal account routing remains available when storage is disabled. */ }
    navigate(requestedRide ? `${customerPath(current)}?section=ride` : customerPath(current), {replace:true});
  }, [navigate]);

  useEffect(() => {
    let mounted = true;
    const params = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const providerError = params.get('error_description') || fragment.get('error_description');
    const requestedNext = params.get('next');
    const recoveryType = params.get('type') === 'recovery';
    const recovery = requestedNext === '/reset-password';

    if (providerError) {
      setError(providerError);
      return () => { mounted = false; };
    }

    // Older MatMove app-passcode recovery emails may still carry an Auth
    // recovery token, but that credential no longer exists in the customer app.
    // Never reinterpret an unsupported recovery destination as an account
    // password reset; clear only this browser's recovery session and return to sign-in.
    if (recoveryType && !recovery) {
      void supabase.auth.signOut({ scope: 'local' }).then(({ error: signOutError }) => {
        if (!mounted) return;
        if (signOutError) throw signOutError;
        setError('This recovery link is no longer supported. Request a new account password reset from MatMove sign in.');
      }).catch(err => {
        if (mounted) setError(err instanceof Error
          ? err.message
          : 'This recovery link is no longer supported. Request a new account password reset from MatMove sign in.');
      });
      return () => { mounted = false; };
    }

    if (recovery) {
      const destination = '/reset-password?type=recovery';
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (!mounted || event !== 'PASSWORD_RECOVERY' || !session?.user) return;
        navigate(destination, { replace: true });
      });

      // Recovery verification is independent of ordinary customer dashboard
      // profile loading. A valid Auth recovery session is all that is needed.
      void supabase.auth.getSession().then(({ data, error: sessionError }) => {
        if (!mounted) return;
        if (sessionError) throw sessionError;
        const userId = data.session?.user.id;
        if (userId && hasVerifiedPasswordRecovery(userId)) {
          navigate(destination, { replace: true });
          return;
        }
        if (!userId) {
          throw new Error('This recovery link is invalid or expired. Request a new recovery link from MatMove sign in.');
        }
        setError('MatMove could not verify this recovery session. Request a new recovery link and open it on this device.');
      }).catch(err => {
        if (mounted) setError(err instanceof Error ? err.message : 'Recovery could not be verified. Request a new link.');
      });

      return () => {
        mounted = false;
        subscription.unsubscribe();
      };
    }

    // Signup confirmation and Google sign-in still use the normal customer session.
    void refreshSession().then(current => {
      if (!mounted) return;
      if (!current) throw new Error('Sign-in was not confirmed. Please return to sign in.');
      navigateAfterCustomerAuth(current);
    }).catch(err => { if (mounted) setError(err?.message || 'Sign-in was not confirmed.'); });
    return () => { mounted = false; };
  }, [refreshSession, navigate, navigateAfterCustomerAuth]);

  return <AuthShell><AuthFormCard title={error ? 'Sign-in needs attention' : 'Completing sign-in'} subtitle="Your existing MatMove account and wallet stay linked.">
    {error ? <><p role="alert">{error}</p><button className="primary-button mt-4" onClick={() => navigate('/login', {replace:true})}>Return to sign in</button><button className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700" onClick={() => navigate('/signup', {replace:true})}>Resend confirmation from sign-up</button></> : <p role="status">Please wait…</p>}
  </AuthFormCard></AuthShell>;
}
