-- Remove the retired customer app passcode feature completely.
-- Historical migrations remain as immutable migration history; this migration
-- removes their live database objects and the legacy plaintext profile column.
-- Password sign-in, password recovery, and device passkeys are not affected.

begin;

do $triggers$
begin
  if to_regclass('public.profiles') is not null then
    execute 'drop trigger if exists matmove_deny_plaintext_passcode on public.profiles';
  end if;

  if to_regclass('public.matmove_customer_passcodes') is not null then
    execute 'drop trigger if exists matmove_customer_passcode_lock_lifecycle on public.matmove_customer_passcodes';
  end if;
end;
$triggers$;

drop function if exists public.matmove_customer_passcode_app_lock_set(boolean, text);
drop function if exists public.matmove_customer_passcode_app_lock_status();
drop function if exists public.matmove_customer_passcode_lock_lifecycle();
drop function if exists public.matmove_customer_passcode(text, text, text);
drop function if exists public.matmove_deny_plaintext_passcode();
drop function if exists public.matmove_pin_crypt(text, text);

drop table if exists public.matmove_customer_passcodes;

-- Keep this non-CASCADE so an unexpected dependency stops the migration
-- rather than silently deleting an unrelated database object.
alter table public.profiles drop column if exists passcode;

notify pgrst, 'reload schema';

commit;
