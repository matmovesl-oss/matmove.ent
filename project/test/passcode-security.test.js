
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
 const appLockMigration=await readFile('supabase/migrations/20261208113000_matmove_customer_app_lock_preferences_v1.sql','utf8');await pg.exec(appLockMigration);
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

 
test('credential recovery screens are separate and each updates only its selected credential',async()=>{
 const app=await readFile('src/App.tsx','utf8');
 const callback=await readFile('src/pages/AuthPages.tsx','utf8');
 const screen=await readFile('src/pages/UpdatePassword.tsx','utf8');
 const lock=await readFile('src/components/CustomerPasscode.tsx','utf8');
 const authService=await readFile('src/services/authService.ts','utf8');
 assert.ok(app.includes('path="/reset-password"') && app.includes('mode="password"'));
 assert.ok(app.includes('path="/reset-passcode"') && app.includes('mode="passcode"'));
 assert.ok(callback.includes("requestedNext === '/reset-passcode'"));
 assert.match(authService,/next=%2Freset-passcode/);
 assert.match(lock,/Your account password will not change/);
 assert.ok(lock.includes("navigate('/forgot-passcode')"));
 assert.doesNotMatch(lock,/setForgotMode\(true\)/);
 assert.doesNotMatch(lock,/requestAccountPasswordReset/);
 const operationStart=screen.indexOf("if (mode === 'password') {\n        const { error: updateError }");
 const operationElse=screen.indexOf("} else {",operationStart);
 const operationEnd=screen.indexOf("localStorage.removeItem",operationElse);
 const passwordBranch=screen.slice(operationStart,operationElse);
 const passcodeBranch=screen.slice(operationElse,operationEnd);
 assert.ok(operationStart>=0 && operationElse>operationStart && operationEnd>operationElse);
 assert.match(passwordBranch,/supabase\.auth\.updateUser\(\{ password \}\)/);
 assert.doesNotMatch(passwordBranch,/customerPasscode|newPin/);
 assert.match(passcodeBranch,/customerPasscode\(userId, 'recover', null, newPin\)/);
 assert.doesNotMatch(passcodeBranch,/updateUser|password/);
});

test('new passcodes use six through nine digits and preserve legacy verification',async()=>{
 const migration=await readFile('supabase/migrations/20261122224429_matmove_customer_passcode_new_pin_six_to_nine_digits_v1.sql','utf8');
 const service=await readFile('src/lib/customerPasscode.ts','utf8');
 const screen=await readFile('src/pages/UpdatePassword.tsx','utf8');
 assert.match(migration,/digits between 6 and 10/);
 assert.match(migration,/\^\[0-9\]\{6,9\}\$/);
 assert.match(migration,/recovery_session_id = session_id/);
 assert.match(migration,/auth\.sessions/);
 assert.match(migration,/recovery_sent_at/);
 assert.doesNotMatch(migration,/auth\.jwt\(\)->'amr'/);
 assert.match(service,/\^\\d\{6,9\}\$/);
 assert.match(service,/\[0-9\]\{6,10\}/); // existing ten-digit credentials remain verifiable
 assert.match(screen,/pattern="\[0-9\]\{6,9\}"/);
 assert.match(screen,/maxLength=\{9\}/);
 assert.match(screen,/slice\(0, 9\)/);
});


test('customer passcode keypad accepts numeric keys and rejects non-digits',async()=>{
 const component=await readFile('src/components/CustomerPasscode.tsx','utf8');
 assert.match(component,/if\(busy\|\|digit\.length!==1\|\|digit<'0'\|\|digit>'9'\)return/);
 assert.match(component,/setPin\(value=>value\.length<limit\?value\+digit:value\)/);
 assert.match(component,/value\.slice\(0,-1\)/);
 assert.match(component,/setPin\(''\)|setNext\(''\)|setConfirm\(''\)/);
 const isDigit=/^\d$/;
 for(const digit of ['0','1','2','3','4','5','6','7','8','9'])assert.equal(isDigit.test(digit),true);
 for(const value of ['','a','12',' 1','١'])assert.equal(isDigit.test(value),false);
});


test('customer keypad appends digits using explicit numeric bounds and functional state updates',async()=>{
 const component=await readFile('src/components/CustomerPasscode.tsx','utf8');
 assert.match(component,/digit\.length!==1\|\|digit<'0'\|\|digit>'9'/);
 assert.match(component,/setPin\(value=>value\.length<limit\?value\+digit:value\)/);
 assert.match(component,/setNext\(value=>value\.length<9\?value\+digit:value\)/);
 assert.match(component,/setConfirm\(value=>value\.length<9\?value\+digit:value\)/);
 assert.match(component,/onClick=\{event=>\{event\.preventDefault\(\);appendDigit\(digit\);\}\}/);
});

test('passcode supports hardware keyboard entry and leaves device biometric prompts to the operating system',async()=>{
 const source=await readFile(new URL('../src/components/CustomerPasscode.tsx',import.meta.url),'utf8');
 assert.match(source,/window\.addEventListener\('keydown',onKeyDown\)/);
 assert.match(source,/event\.key==='Backspace'\|\|event\.key==='Delete'/);
 assert.match(source,/event\.key==='Enter'/);
 assert.doesNotMatch(source,/registerPasskey\(\)|signInWithPasskey\(\)|passkey\.list|Face ID|Touch ID|Unlock with.*biometric/i);
});

test('passcode physical keyboard handles the actual focused PIN field and numeric keypad codes',async()=>{
 const source=await readFile(new URL('../src/components/CustomerPasscode.tsx',import.meta.url),'utf8');
 assert.match(source,/inputMode="none"/);
 assert.match(source,/ref=\{key===activePinField\?pinEntryRef:null\}/);
 assert.match(source,/onChange=\{e=>set\(e\.target\.value\.replace\(\/\[\^0-9\]\/g,''\)\.slice\(0,length\)\)\}/);
 assert.match(source,/Numpad\[0-9\]/);
 assert.match(source,/pinEntryRef\.current\?\.focus/);
});

test('MatMove does not add an in-app biometric enrollment or unlock control',async()=>{
 const source=await readFile(new URL('../src/components/CustomerPasscode.tsx',import.meta.url),'utf8');
 assert.match(source,/customerPasscode\(id,'status'\)/);
 assert.match(source,/customerPasscode\(id,creating\?'create':changing\?'change':'verify'/);
 assert.doesNotMatch(source,/setPasskeyCount|registerPasskey|signInWithPasskey|passkeyCheckError|biometricSupported|Face ID|Touch ID/i);
});

test('passcode unlock uses clear unlock wording while preserving server verification',async()=>{
 const source=await readFile(new URL('../src/components/CustomerPasscode.tsx',import.meta.url),'utf8');
 assert.match(source,/'Save passcode':'Unlock'/);
 assert.match(source,/customerPasscode\(id,creating\?'create':changing\?'change':'verify'/);
 assert.doesNotMatch(source,/Checking…|Unlocking…/);
});

test('passcode keypad renders and accepts local entry while server status is loading',async()=>{
 const source=await readFile('src/components/CustomerPasscode.tsx','utf8');
 const statusStart=source.indexOf('{status&&<>');
 const statusEnd=source.indexOf('               </>}',statusStart);
 const keypad=source.indexOf('{keypad}',statusEnd);
 const submit=source.indexOf('<button type="submit" disabled={busy||loadingStatus||!status}',keypad);
 assert.ok(statusStart>=0&&statusEnd>statusStart&&keypad>statusEnd&&submit>keypad);
 assert.match(source,/!status&&pinField\('Passcode',pin,'pin',9\)/);
 assert.match(source,/!status&&pinMirror\('Passcode',pin,'pin',setPin,9\)/);
 assert.match(source,/disabled=\{busy\|\|loadingStatus\|\|!status\}/);
 assert.match(source,/setPin\(value=>value\.length<limit\?value\+digit:value\)/);
 assert.match(source,/setNext\(value=>value\|\|pin\.slice\(0,9\)\)/);
});

test('customer portal profile reads use an explicit allowlist without the legacy passcode column',async()=>{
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


test('a customer with no saved passcode cannot bypass setup because app-lock preference defaults off',async()=>{
 const component=await readFile('src/components/CustomerPasscode.tsx','utf8');
 const loadStart=component.indexOf('async function load()');
 const loadEnd=component.indexOf('useEffect(()=>{',loadStart);
 const load=component.slice(loadStart,loadEnd);
 assert.ok(loadStart>=0&&loadEnd>loadStart);
 assert.match(load,/if\(d\.configured&&d\.digits>=6&&!d\.enabled\)/);
 assert.match(load,/setPortalUnlocked\(id,false\)/);
 assert.match(component,/if\(next\.configured&&next\.digits>=6&&!next\.enabled&&!unlockedNow\.current\)/);
 assert.match(component,/const allowed=unlocked&&status\?\.configured===true&&status\.digits>=6/);
 assert.match(component,/if\(!current\?\.configured\|\|current\.digits<6\|\|current\.enabled\)lock\(\)/);
});
