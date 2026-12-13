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
    // Keep Google/email profile data available to onboarding without creating a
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
  // A Google OAuth session without a Customer profile is a valid new signup.
  // Route it to role selection and prefill verified provider identity data;
  // the customer must still enter and save their Sierra Leone phone number.
  return { user: { id: session.user.id, email: session.user.email || '',
    phone: session.user.phone || metadata.phone || '', firstName: metadataFirstName, lastName: metadataLastName },
    roles: [], kycStatus: 'not_started' };
}

export type CustomerSignupResult =
  | { status: 'authenticated'; session: AuthSession }
  | { status: 'confirmation_pending' | 'existing_account' };

export async function signUp(email: string, phone: string, password: string): Promise<CustomerSignupResult> {
  const normalizedPhone = normalizeCustomerPhone(phone);
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedPhone || password.length < 8) throw new Error('Enter an email, valid phone number and password of at least 8 characters.');
  const { data, error } = await supabase.auth.signUp({ email: normalizedEmail, password,
    options: { data: { phone: normalizedPhone, ...emailReferralMetadata(normalizedEmail) }, emailRedirectTo: customerAuthRedirect('/auth/callback') } });

  if (error) {
    // Some Auth configurations return a direct duplicate response.
    // Do not create a second MatMove profile or replace the existing account.
    if (/user already registered/i.test(error.message || '')) return { status: 'existing_account' };
    throw error;
  }

  // With email confirmation enabled, GoTrue may return an obfuscated user
  // with no identities for an address that is already registered.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { status: 'existing_account' };
  }

  if (data.session) {
    const session = await getCustomerSession();
    if (session) return { status: 'authenticated', session };
  }

  // Email confirmation must finish before the customer creates or selects a role.
  return { status: 'confirmation_pending' };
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

export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google',
    options: { redirectTo: customerAuthRedirect('/auth/callback') } });
  if (error) throw error;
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

export async function resetPasscode(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: customerAuthRedirect('/auth/callback?type=recovery&next=%2Freset-passcode') });
  if (error) throw error;
}
