export function customerRideDestination(session: {
  activeRole?: string | null;
  roles?: string[] | null;
  user?: { phone?: string | null } | null;
} | null | undefined): string;
