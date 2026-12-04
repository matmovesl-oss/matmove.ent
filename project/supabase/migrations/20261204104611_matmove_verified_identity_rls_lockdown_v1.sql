-- Defense in depth for the private National ID ciphertext store.
alter table private.matmove_verified_identities enable row level security;
revoke all privileges on table private.matmove_verified_identities from public, anon, authenticated, service_role;
