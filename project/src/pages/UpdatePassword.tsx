import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { hasVerifiedPasswordRecovery, clearVerifiedPasswordRecovery } from '@/services/authRecoveryState';
import { LockKeyhole, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';

export function UpdatePassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [checkingRecovery, setCheckingRecovery] = useState(true);

  useEffect(() => {
    let active = true;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const searchParams = new URLSearchParams(window.location.search);
    const marker = hashParams.get('type') === 'recovery' ||
      searchParams.get('type') === 'recovery' || searchParams.has('code');
    const providerError = hashParams.get('error_description') || searchParams.get('error_description');

    if (providerError) {
      setError(providerError);
      setCheckingRecovery(false);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' && session?.user && hasVerifiedPasswordRecovery(session.user.id)) {
        setRecoveryReady(true);
        setError('');
      }
    });

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) {
        setError(sessionError.message);
        return;
      }
      if (marker && data.session?.user && hasVerifiedPasswordRecovery(data.session.user.id)) {
        setRecoveryReady(true);
        setError('');
      } else if (!providerError) {
        setError('This recovery link is invalid or expired. Request a new recovery email from MatMove sign in.');
      }
    }).catch((err: any) => {
      if (active) setError(err?.message || 'Recovery session could not be verified.');
    }).finally(() => {
      if (active) setCheckingRecovery(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!recoveryReady) {
      setError('Open the recovery link from your verified email before changing your password.');
      return;
    }
    if (password.length < 8) return setError('Password must be at least 8 characters long.');
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setLoading(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (sessionError || !userId || !hasVerifiedPasswordRecovery(userId)) {
        throw new Error('Recovery verification expired. Request a fresh recovery email and try again.');
      }

      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;

      clearVerifiedPasswordRecovery(userId);
      localStorage.removeItem('matmove_last_active');
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      setSuccess(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to update password.');
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm">
          <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 size={32} />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Password Updated</h2>
          <p className="text-slate-500 mt-2">Your account password has been changed. Sign in again to continue.</p>
          <button type="button" onClick={() => navigate('/login', { replace: true })} className="mt-6 w-full rounded-xl bg-blue-700 p-3 font-bold text-white">Continue to sign in</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-sm">
        <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center mb-6">
          <LockKeyhole size={24} />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 mb-2">Reset Your Password</h2>
        <p className="text-slate-500 text-sm mb-6">Choose a new account password to secure your MatMove account.</p>

        {checkingRecovery && <p role="status" className="mb-4 text-sm text-slate-600">Verifying your secure recovery link…</p>}
        {!checkingRecovery && !recoveryReady && <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">A valid recovery session is required. Return to sign in and request another recovery email.</p>}
        {error && (
          <div className="bg-red-50 text-red-700 p-4 rounded-xl flex items-start gap-3 mb-6 border border-red-100 text-sm">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 uppercase tracking-wide">New Password</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" className="w-full border border-slate-300 p-3.5 rounded-xl outline-none focus:ring-2 focus:ring-blue-600" placeholder="At least 8 characters" />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 uppercase tracking-wide">Confirm Password</label>
            <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" className="w-full border border-slate-300 p-3.5 rounded-xl outline-none focus:ring-2 focus:ring-blue-600" placeholder="Re-enter your password" />
          </div>
          <button type="submit" disabled={loading || checkingRecovery || !recoveryReady} className="w-full bg-blue-600 text-white p-3.5 rounded-xl font-bold mt-2 hover:bg-blue-700 transition flex justify-center disabled:opacity-50">
            {loading ? <Loader2 className="animate-spin" size={20} /> : 'Save new password'}
          </button>
        </form>
      </div>
    </div>
  );
}
