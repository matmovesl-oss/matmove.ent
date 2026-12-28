/**
 * Resolve a post-login Book a Ride request without ever treating Driver
 * workspace access as Rider access. The role selector performs an explicit,
 * server-verified switch or lets the customer add Rider access.
 */
export function customerRideDestination(session) {
  const roles = Array.isArray(session?.roles) ? session.roles : [];
  const activeRole = roles.includes(session?.activeRole) ? session.activeRole : null;
  if (!session?.user?.phone) return '/select-role?next=ride';
  if (activeRole === 'rider' || activeRole === 'merchant') {
    return `/customer/${activeRole}?section=ride`;
  }
  return '/select-role?next=ride';
}
