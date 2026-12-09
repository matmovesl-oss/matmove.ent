import {captureReferralIdentity,emailReferralMetadata,recordSignupReferral} from './referralSignup';

import { supabase } from '@/lib/supabase';
import { customerAuthRedirect } from './authRedirect';
import type { AuthSession, UserRole } from '@/types';
import { normalizeCustomerPhone } from '../../shared/customer-access.js';

export function scopeOnboardingDraft(userId: string | null) {
  if (sessionStorage.getItem('ob_owner_id') !== userId) {
    Object.keys(sessionStorage).filter(key => key.startsWith('ob_')).forEach(key => sessionStorage.removeItem(key));
    if (userId) sessionStorage.setItem('ob_owner_id', userId);
  }
}

export function customerSessionErrorMessage(message: unknown): string {
  const raw = String(message || 'Unable to load your MatMove account.').trim();
  if (/A customer account is required/i.test(raw)) {
    return 'This login is not currently linked to a Rider, Driver or Merchant account. If you previously had a Customer account, ask the MatMove Admin owner to restore your original role. Do not create another account.';
  }
  if (/active Admin account cannot use the Customer Portal|active Admin account cannot create a Customer account/i.test(raw)) {
    return 'This account has active Admin access. Use the MatMove Admin portal, or ask the Admin owner to remove Admin access before returning to the Customer Portal.';
  }
  if (/Customer roles need support review|Approved account roles need support review/i.test(raw)) {
    return 'Your account has conflicting Customer roles and needs support review. Your existing login, wallet and financial history have not been replaced.';
  }
  return raw.replace(/^(FORBIDDEN|INVALID|CONFLICT):\s*/i, '');
}

export async function getCustomerSession(): Promise<AuthSession | null> {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session?.user) { scopeOnboardingDraft(null); return null; }
  scopeOnboardingDraft(session.user.id);
  const result = await supabase.rpc('matmove_customer_me');
  if (result.error) throw new Error(customerSessionErrorMessage(result.error.message));
  const metadata = session.user.user_metadata || {};
  const fullName = String(metadata.full_name || metadata.name || '').trim();
  const nameParts = fullName ? fullName.split(/\s+/) : [];
  const metadataFirstName = String(metadata.given_name || metadata.first_name || nameParts[0] || '').trim();
  const metadataLastName = String(metadata.family_name || metadata.last_name || nameParts.slice(1).join(' ') || '').trim();
  if (result.data) {
    if (result.data.user?.id !== session.user.id || !Array.isArray(result.data.roles) ||
      result.data.roles.some((role: string) => !['rider','driver','merchant'].includes(role))) {
      throw new Error(customerSessionErrorMessage('FORBIDDEN: A customer account is required.'));
    }
    captureReferralIdentity(session.user);
    const customer=result.data as AuthSession;
    const activeRole = (customer.activeRole && customer.roles.includes(customer.activeRole))
      ? customer.activeRole : customer.roles[0] || null;
    // Keep verified Auth profile metadata available to onboarding without creating a
    // second profile or overwriting any existing customer record.
    return {...customer,activeRole,roleStatuses:customer.roleStatuses||{},user:{
      ...customer.user,
      email:customer.user.email||session.user.email||'',
      phone:customer.user.phone||session.user.phone||metadata.phone||'',
      firstName:customer.user.firstName||metadataFirstName,
      lastName:customer.user.lastName||metadataLastName
    }};
  }
  captureReferralIdentity(session.user);
  // An email-confirmed session without a Customer profile is a valid new signup.
  // Route it to role selection and prefill any verified Auth identity data;
  // the customer must still enter and save an internationally formatted mobile number.
  return { user: { id: session.user.id, email: session.user.email || '',
    phone: session.user.phone || metadata.phone || '', firstName: metadataFirstName, lastName: metadataLastName },
    roles: [], kycStatus: 'not_started' };
}

export type CustomerSignupStatus = 'authenticated' | 'confirmation_pending' | 'existing_account';

export async function signUp(email: string, phone: string, password: string): Promise<{status: CustomerSignupStatus; session?: AuthSession}> {
  const normalizedPhone = normalizeCustomerPhone(phone);
  if (!email.trim() || !normalizedPhone || password.length < 8) throw new Error('Enter an email, valid phone number and password of at least 8 characters.');
  const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password,
    options: { data: { phone: normalizedPhone, ...emailReferralMetadata(email) }, emailRedirectTo: customerAuthRedirect('/auth/callback') } });
  if (error) {
    // Older Supabase Auth configurations return this explicit duplicate response.
    // Keep the UI wording generic so signup never becomes an account-enumeration API.
    if (/user already registered/i.test(error.message || '')) return {status: 'existing_account'};
    throw error;
  }
  if (Array.isArray(data.user?.identities) && data.user.identities.length === 0) {
    // With email confirmation enabled, GoTrue can return an obfuscated user for
    // an address already registered. No second account or confirmation email exists.
    return {status: 'existing_account'};
  }
  if (data.session) {
    const session = await getCustomerSession();
    return session ? {status: 'authenticated', session} : {status: 'confirmation_pending'};
  }
  return {status: 'confirmation_pending'};
}

export async function customerResumePath(current: AuthSession): Promise<string> {
  const role = current.activeRole && current.roles.includes(current.activeRole)
    ? current.activeRole : current.roles[0] || null;
  if (!role || !current.user.phone) return '/select-role';

  const currentStatus = current.roleStatuses?.[role]
    || (current.activeRole === role ? current.kycStatus : 'not_started');
  if (['approved','pending','submitted','under_review'].includes(currentStatus)) {
    return `/customer/${role}`;
  }

  // The server is the source of truth for the last completed onboarding step.
  // KycWorkspace restores the saved payload and advances to its stored step.
  const result = await supabase.rpc('matmove_customer_kyc_draft', {p_role: role});
  if (result.error) throw new Error(customerSessionErrorMessage(result.error.message));
  const record = result.data as {
    role?: string;
    status?: string;
    locked?: boolean;
    step?: string;
    payload?: Record<string, unknown> | null;
    updatedAt?: string | null;
  } | null;
  if (!record || record.role !== role) throw new Error('MatMove could not confirm your saved onboarding progress. Reload your account and try again.');

  const savedStatus = String(record.status || currentStatus || 'not_started');
  if (record.locked === true || ['approved','pending','submitted','under_review'].includes(savedStatus)) {
    return `/customer/${role}`;
  }

  const hasServerProgress = !!record.updatedAt && !!record.payload && Object.keys(record.payload).length > 0;
  // Riders may use the core service without KYC. Do not force a returning Rider
  // who deliberately skipped verification into an empty onboarding form.
  if (role === 'rider' && savedStatus === 'not_started' && !hasServerProgress) {
    return '/customer/rider';
  }

  // Accept only real onboarding routes from the server. KycWorkspace reloads the
  // authoritative payload and checks the same step before it renders the form.
  const allowedSteps = ['personal','identity','documents','selfie','vehicle','review'];
  const resumeStep = allowedSteps.includes(String(record.step)) ? String(record.step) : 'personal';
  return `/onboarding/${resumeStep}?resume=1`;
}

export async function resendSignupConfirmation(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) throw new Error('Enter your email address first.');
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: normalized,
    options: { emailRedirectTo: customerAuthRedirect('/auth/callback') }
  });
  if (error) throw error;
}

export async function signIn(email: string, password: string): Promise<AuthSession> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw error;
  const session = await getCustomerSession();
  if (!session) throw new Error('Sign-in was not confirmed. Please try again.');
  return session;
}

export async function saveCustomerAccount(role: UserRole, phone: string): Promise<AuthSession> {
  const result = await supabase.rpc('matmove_save_customer_account', { p_role: role, p_phone: normalizeCustomerPhone(phone) });
  if (result.error) throw new Error(result.error.message);
  const session = await getCustomerSession();
  if (!session || !session.roles.includes(role)) throw new Error('Account setup was not confirmed. Retry without creating another account.');
  sessionStorage.setItem('ob_role', role);
  // Attribution is optional and separate from account creation and wallet payments.
  void recordSignupReferral(session.user.id).catch(() => null);
  return session;
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  scopeOnboardingDraft(null);
}

export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: customerAuthRedirect('/auth/callback?type=recovery&next=%2Freset-password') });
  if (error) throw error;
}
