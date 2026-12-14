
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFile} from 'node:fs/promises';
const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',staff='33333333-3333-4333-8333-333333333333',fresh='44444444-4444-4444-8444-444444444444';
test('six-digit passcodes privately migrate and persist rate limits without KYC or money changes',async t=>{
 const pg=new PGlite({extensions:{pgcrypto},postgresqlconf:['shared_buffers=16MB','max_connections=10','work_mem=1MB']});
 try{
 await pg.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create function auth.uid() returns uuid language sql stable as $select$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $select$;
 create function auth.jwt() returns jsonb language sql stable as $select$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $select$;
 create table auth.users(id uuid primary key,recovery_sent_at timestamptz);insert into auth.users(id) values('${uid}'),('${other}'),('${staff}'),('${fresh}');
 create table auth.sessions(id uuid primary key,user_id uuid not null,created_at timestamptz not null,not_after timestamptz);
 create table profiles(id uuid primary key references auth.users(id),role text,passcode text,kyc_status text,full_name text);
 insert into profiles values('${uid}','rider','0123','approved','Verified Customer'),('${other}','merchant',null,'pending','Merchant'),('${staff}','driver',null,'approved','Staff'),('${fresh}','rider',null,'pending','New Customer');
 create table user_roles(profile_id uuid,role text);insert into user_roles select id,role from profiles;
 create table matmove_staff_access(id uuid primary key,is_active boolean,removed_at timestamptz);insert into matmove_staff_access values('${staff}',true,null);
 create table wallets(user_id uuid,balance numeric);insert into wallets values('${uid}',42.50);
 grant usage on schema auth,public to authenticated,anon,service_role;grant select,update on profiles to authenticated;
 `);
 const home=await readFile('docs/PORTAL_HOME_SETUP.sql','utf8');await pg.exec(home.slice(home.indexOf('create or replace function public.matmove_preferences_role('),home.indexOf('create or replace function public.matmove_home_preferences(')));
 const sql=await readFile('docs/PASSCODE_SECURITY_SETUP.sql','utf8');await pg.exec(sql);
 const nineDigitMigration=await readFile('supabase/migrations/20261122224429_matmove_customer_passcode_new_pin_six_to_nine_digits_v1.sql','utf8');await pg.exec(nineDigitMigration);
 const appLockMigration=await readFile('supabase/migrations/20261208072715_matmove_customer_app_lock_preferences_v1.sql','utf8');await pg.exec(appLockMigration);
 const session=async(id,role='authenticated')=>{await pg.exec('reset role');await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await pg.exec('set role '+role);};
 const rpc=async(action,pin=null,next=null)=>(await pg.query('select public.matmove_customer_passcode($1,$2,$3) d',[action,pin,next])).rows[0].d;
 const lockStatus=async()=>(await pg.query('select public.matmove_customer_passcode_app_lock_status() d')).rows[0].d;
 const setAppLock=async(enabled,pin=null)=>(await pg.query('select public.matmove_customer_passcode_app_lock_set($1,$2) d',[enabled,pin])).rows[0].d;
 await t.test('existing passcode is salted/hashed once and cleared from the readable profile',async()=>{
 const row=(await pg.query('select * from matmove_customer_passcodes where user_id=$1',[uid])).rows[0];assert.match(row.pin_hash,/^\$2a\$10\$/);assert.equal(row.digits,4);assert.equal((await pg.query('select passcode from profiles where id=$1',[uid])).rows[0].passcode,null);
 await session(uid);const status=await rpc('status');assert.equal(status.digits,4);assert.equal(status.configured,true);assert.equal(status.ok,false);const lock=await lockStatus();assert.equal(lock.configured,true);assert.equal(lock.enabled,true);assert.ok(!JSON.stringify(status).includes('012345'));assert.ok(!('pin_hash' in status));
 });
  await t.test('legacy four-digit verification upgrades to six digits and preserves identity and balance',async()=>{
  await session(uid);assert.equal((await rpc('verify','0123')).code,'upgrade_required');await assert.rejects(rpc('change','0123','1234'),/6 and 9 digits/);
  const saved=await rpc('change','0123','112233');assert.equal(saved.code,'saved');assert.equal(saved.digits,6);assert.equal(saved.ok,true);
  assert.equal((await rpc('verify','112233')).code,'verified');await assert.rejects(rpc('verify','0123'),/current passcode/);
 await pg.exec('reset role');assert.equal((await pg.query('select kyc_status from profiles where id=$1',[uid])).rows[0].kyc_status,'approved');assert.equal((await pg.query('select balance from wallets where user_id=$1',[uid])).rows[0].balance,'42.50');
 });
 await t.test('existing customers can securely turn the app lock off and back on without deleting their passcode',async()=>{
  await session(uid);
  assert.equal((await lockStatus()).enabled,true);
  const disabled=await setAppLock(false,'112233');
  assert.equal(disabled.ok,true);assert.equal(disabled.code,'disabled');assert.equal(disabled.enabled,false);
  assert.equal((await rpc('status')).configured,true);assert.equal((await lockStatus()).enabled,false);
  const wrong=await setAppLock(true,'999999');
  assert.equal(wrong.ok,false);assert.equal(wrong.code,'incorrect');assert.equal(wrong.enabled,false);
  const enabled=await setAppLock(true,'112233');
  assert.equal(enabled.ok,true);assert.equal(enabled.code,'enabled');assert.equal(enabled.enabled,true);
  assert.equal((await lockStatus()).enabled,true);
  await pg.exec('reset role');
  const persisted=(await pg.query('select pin_hash,app_lock_enabled from matmove_customer_passcodes where user_id=$1',[uid])).rows[0];
  assert.match(persisted.pin_hash,/^\$2a\$10\$/);assert.equal(persisted.app_lock_enabled,true);
 });
 await t.test('new customers start with the app lock off and creating a passcode is an explicit opt-in',async()=>{
  await session(other);
  const before=await lockStatus();assert.equal(before.configured,false);assert.equal(before.enabled,false);
  await assert.rejects(setAppLock(true),/Create a passcode before enabling/i);
  const created=await rpc('create',null,'654321');
  assert.equal(created.code,'saved');assert.equal((await lockStatus()).enabled,true);
  const disabled=await setAppLock(false,'654321');assert.equal(disabled.ok,true);assert.equal(disabled.enabled,false);
 });
 await t.test('app-lock toggle shares passcode cooldown and cannot be called by anonymous or staff identities',async()=>{
  await session(uid);
  await setAppLock(false,'112233');
  for(let i=0;i<5;i++){const attempt=await setAppLock(true,'999999');assert.equal(attempt.ok,false);}
  assert.equal((await setAppLock(true,'112233')).code,'cooldown');
  await pg.exec('reset role');
  await pg.query("update matmove_customer_passcodes set blocked_until=now()-interval '1 second' where user_id=$1",[uid]);
  await session(null,'anon');
  await assert.rejects(lockStatus(),/permission denied/);
  await assert.rejects(setAppLock(true,'112233'),/permission denied/);
  await session(staff);
  await assert.rejects(lockStatus(),/Customer account required/);
  await assert.rejects(setAppLock(true,'112233'),/Customer account required/);
 });
 await t.test('rerunning the app-lock migration preserves a customer opt-out',async()=>{
  await session(uid);
  await setAppLock(false,'112233');
  await pg.exec('reset role');
  await pg.exec(appLockMigration);
  await session(uid);
  assert.equal((await lockStatus()).enabled,false);
 });
 await t.test('five wrong guesses persist a cooldown across status, create and verify calls',async()=>{
 await session(uid);await rpc('verify','112233');for(let i=0;i<5;i++){const r=await rpc('verify','999999');assert.equal(r.ok,false);assert.equal(r.attemptsRemaining,4-i);}
 const blocked=await rpc('verify','112233');assert.equal(blocked.code,'cooldown');assert.equal(blocked.ok,false);assert.ok(blocked.retryAfterSeconds>0);
 assert.equal((await rpc('status')).code,'cooldown');assert.equal((await rpc('create',null,'777777')).code,'cooldown');
 await pg.exec('reset role');assert.equal((await pg.query('select failures from matmove_customer_passcodes where user_id=$1',[uid])).rows[0].failures,5);
 await pg.query("update matmove_customer_passcodes set blocked_until=now()-interval '1 second' where user_id=$1",[uid]);await session(uid);assert.equal((await rpc('verify','112233')).ok,true);assert.equal((await rpc('status')).attemptsRemaining,5);
 });
 await t.test('new setup requires six digits and cannot reset an existing passcode',async()=>{
 await session(fresh);assert.equal((await rpc('status')).configured,false);await assert.rejects(rpc('create',null,'1234'),/6 and 9 digits/);
 assert.equal((await rpc('create',null,'654321')).code,'saved');assert.equal((await rpc('create',null,'000000')).code,'already_configured');
 assert.equal((await rpc('change','999999','777777')).ok,false);assert.equal((await rpc('verify','654321')).ok,true);assert.equal((await rpc('change','654321','777777')).code,'saved');assert.equal((await rpc('verify','777777')).ok,true);
 });
 await t.test('private tables, hashing helpers, plaintext writes and anonymous/staff access stay denied',async()=>{
 await assert.rejects(pg.query('select * from matmove_customer_passcodes'),/permission denied/);await assert.rejects(pg.query('update matmove_customer_passcodes set failures=0'),/permission denied/);await assert.rejects(pg.query("select public.matmove_pin_crypt('123456',null)"),/permission denied/);
 await assert.rejects(pg.query('update profiles set passcode=$1 where id=$2',['123456',other]),/Plaintext passcodes are disabled/);
 await session(null,'anon');await assert.rejects(rpc('status'),/permission denied/);await session(staff);await assert.rejects(rpc('status'),/Customer account required/);await session(null);await assert.rejects(rpc('status'),/Sign in/);
 });
 await t.test('reruns preserve hashes and attempt counters; status never claims an unlock',async()=>{
 await session(uid);await rpc('verify','999999');await pg.exec('reset role');const before=(await pg.query('select * from matmove_customer_passcodes where user_id=$1',[uid])).rows[0];await pg.exec(sql);await pg.exec(nineDigitMigration);await pg.exec(appLockMigration);assert.deepEqual((await pg.query('select * from matmove_customer_passcodes where user_id=$1',[uid])).rows[0],before);
 await session(uid);assert.equal((await rpc('status')).ok,false);assert.equal((await rpc('status')).userId,uid);
 });

 await t.test('passcode recovery requires a fresh one-time verified Auth session and changes no password or wallet data',async()=>{
  await session(uid);
  await assert.rejects(rpc('recover',null,'654321'),/fresh, verified email-recovery session/i);

  const firstSession='44444444-4444-4444-8444-444444444444';
  await pg.exec('reset role');
  await pg.query('update auth.users set recovery_sent_at=now() where id=$1',[uid]);
  await pg.query('insert into auth.sessions(id,user_id,created_at,not_after) values($1,$2,now(),null)',[firstSession,uid]);
  await session(uid);
  await pg.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:firstSession})]);

  const recovered=await rpc('recover',null,'654321');
  assert.equal(recovered.code,'saved');assert.equal(recovered.ok,true);assert.equal(recovered.digits,6);
  assert.equal((await rpc('verify','654321')).ok,true);
  await assert.rejects(rpc('recover',null,'123456'),/already reset the passcode/i);

  const secondSession='55555555-5555-4555-8555-555555555555';
  await pg.exec('reset role');
  await pg.query('update auth.users set recovery_sent_at=now() where id=$1',[uid]);
  await pg.query('insert into auth.sessions(id,user_id,created_at,not_after) values($1,$2,now(),null)',[secondSession,uid]);
  await session(uid);
  await pg.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:secondSession})]);
  await assert.rejects(rpc('recover',null,'12345'),/6 and 9 digits/i);
  await assert.rejects(rpc('recover',null,'12345678901'),/6 and 9 digits/i);
  await assert.rejects(rpc('recover',null,'1234567890'),/6 and 9 digits/i);
  const nineDigitReset=await rpc('recover',null,'123456789');
  assert.equal(nineDigitReset.code,'saved');assert.equal(nineDigitReset.digits,9);
  assert.equal((await rpc('verify','123456789')).ok,true);
  await pg.exec('reset role');
  assert.equal((await pg.query('select balance from wallets where user_id=$1',[uid])).rows[0].balance,'42.50');
  assert.equal((await pg.query('select kyc_status from profiles where id=$1',[uid])).rows[0].kyc_status,'approved');
 });

 await t.test('existing ten-digit legacy passcodes remain verifiable while new passcodes are capped at nine digits',async()=>{
 const legacyTen='66666666-6666-4666-8666-666666666666';
 await pg.exec('reset role');
 await pg.query('insert into auth.users(id) values($1)',[legacyTen]);
 await pg.query("insert into profiles values($1,'rider',null,'approved','Legacy Ten Digit Customer')",[legacyTen]);
 await pg.query("insert into user_roles(profile_id,role) values($1,'rider')",[legacyTen]);
 const pinHash=(await pg.query('select public.matmove_pin_crypt($1,null) as pin_hash',['1234567890'])).rows[0].pin_hash;
 await pg.query(
   'insert into matmove_customer_passcodes(user_id,pin_hash,digits) values($1,$2,10)',
   [legacyTen,pinHash]
 );
 await session(legacyTen);
 const verified=await rpc('verify','1234567890');
 assert.equal(verified.ok,true);
 assert.equal(verified.code,'verified');
 assert.equal(verified.digits,10);
 await assert.rejects(rpc('change','1234567890','1234567890'),/6 and 9 digits/);
 assert.equal((await rpc('verify','1234567890')).ok,true);
});
 }finally{await pg.close();}
});

 

test('customer portal profile reads keep an explicit allowlist without the legacy passcode column',async()=>{
 const source=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8');
 const columns=source.match(/const CUSTOMER_PROFILE_COLUMNS = '([^']+)'/)?.[1]||'';
 assert.ok(columns);
 assert.ok(columns.split(',').includes('id'));
 assert.ok(columns.split(',').includes('is_wallet_frozen'));
 assert.equal(columns.split(',').includes('passcode'),false);
 assert.equal((source.match(/\.from\('profiles'\)\s*\.select\(CUSTOMER_PROFILE_COLUMNS\)/g)||[]).length,2);
 assert.doesNotMatch(source,/\.from\('profiles'\)\s*\.select\('\*'\)/);
});

test('customer profile realtime subscriptions request only the row id',async()=>{
 const app=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8');
 const walletAccess=await readFile(new URL('../src/lib/useWalletAccess.ts',import.meta.url),'utf8');
 assert.match(app,/table:'profiles',\s*filter:`id=eq\.\$\{userId\}`,\s*select:\['id'\]/);
 assert.match(walletAccess,/table:\s*'profiles',[\s\S]{0,150}select:\s*\['id'\]/);
});

test('customer portal does not mount numeric app passcode controls or recovery routes',async()=>{
 const app=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8');
 const auth=await readFile(new URL('../src/pages/AuthPages.tsx',import.meta.url),'utf8');
 const recovery=await readFile(new URL('../src/pages/PasswordPages.tsx',import.meta.url),'utf8');
 const update=await readFile(new URL('../src/pages/UpdatePassword.tsx',import.meta.url),'utf8');
 const service=await readFile(new URL('../src/services/authService.ts',import.meta.url),'utf8');
 assert.match(app,/return <PortalContent \/>/);
 assert.doesNotMatch(app,/CustomerPasscode|CustomerAppSecurity|customerPasscode|deletePin|forgot-passcode|reset-passcode|Lock app/i);
 assert.doesNotMatch(auth,/Forgot passcode|forgot-passcode|reset-passcode/i);
 assert.doesNotMatch(recovery,/passcode|Passcode/i);
 assert.doesNotMatch(update,/customerPasscode|passcode|Passcode/i);
 assert.doesNotMatch(service,/resetPasscode|reset-passcode/);
 assert.match(app,/<PasskeySecurity key=\{profile\.id\} userId=\{profile\.id\}\/\>/);
});
