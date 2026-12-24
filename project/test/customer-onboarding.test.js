
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {assertAllowed,authorize} from '../server/wallet-security.js';
import {normalizeCustomerPhone,resolveCustomerRole,customerCapabilities} from '../shared/customer-access.js';
const rider='11111111-1111-4111-8111-111111111111',driver='22222222-2222-4222-8222-222222222222',merchant='33333333-3333-4333-8333-333333333333',admin='44444444-4444-4444-8444-444444444444',adminWithoutProfile='55555555-5555-4555-8555-555555555555';
const sql=()=>readFile(new URL('../docs/CUSTOMER_ONBOARDING_SETUP.sql',import.meta.url),'utf8');
const roleFoundation=()=>readFile(new URL('../supabase/migrations/20261204104543_matmove_multi_role_kyc_foundation_v1.sql',import.meta.url),'utf8');
const privateIdentityLockdown=()=>readFile(new URL('../supabase/migrations/20261204104611_matmove_verified_identity_rls_lockdown_v1.sql',import.meta.url),'utf8');
async function fixture(){
 const pg=new PGlite();
 await pg.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;create schema extensions;create schema vault;
 create table vault.secrets(name text primary key);
 create table vault.decrypted_secrets(name text primary key,decrypted_secret text not null);
 insert into vault.secrets values('matmove_kyc_nin_encryption_key');
 insert into vault.decrypted_secrets values('matmove_kyc_nin_encryption_key','test-only-kyc-encryption-key-not-for-production-123456789');
 create function extensions.pgp_sym_encrypt(text,text,text) returns bytea language sql immutable as 'select convert_to(''test-encrypted:''||$1,''UTF8'')';
 create function extensions.hmac(bytea,bytea,text) returns bytea language sql immutable as 'select decode(md5(encode($1,''hex'')||encode($2,''hex'')),''hex'')';
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
 create type user_role as enum('rider','driver','merchant','admin','corporate');
 create type kyc_status as enum('not_started','draft','submitted','under_review','approved','rejected','resubmission_required');
 create table profiles(id uuid primary key references auth.users(id),first_name text,last_name text,phone text unique,email text unique,date_of_birth date,nationality text,country text default 'Sierra Leone',residential_address text,city text,kyc_status text default 'pending',created_at timestamptz default now(),updated_at timestamptz default now(),full_name text,phone_number text,address text,role text check(role in ('rider','driver','merchant','admin','corporate')),vehicle_type text,plate_number text,driver_license_no text,business_name text,business_type text,tax_id text,id_card_url text,selfie_url text,license_doc_url text,business_doc_url text,operating_region text,id_card_back_url text,passcode text,is_wallet_frozen boolean not null default false);
 create table user_roles(profile_id uuid references profiles(id),role user_role,created_at timestamptz default now(),primary key(profile_id,role));
 create table kyc_submissions(id uuid primary key default gen_random_uuid(),profile_id uuid references profiles(id),target_role user_role,status kyc_status default 'draft',rejection_reason text,submitted_at timestamptz,reviewed_at timestamptz,reviewer_id uuid,created_at timestamptz default now());
 create table kyc_documents(id uuid primary key default gen_random_uuid(),submission_id uuid references kyc_submissions(id),document_type text not null,storage_path text not null,file_name text,file_size_bytes bigint,created_at timestamptz default now());
 create table wallets(id uuid primary key default gen_random_uuid(),user_id uuid,currency text,balance numeric default 0,is_frozen boolean default false,monime_account_id text);
 create table storage.objects(bucket_id text,name text,metadata jsonb,primary key(bucket_id,name));
 create table test_staff_assignments(id uuid primary key,is_active boolean,permissions jsonb);
 create table matmove_staff_access(id uuid primary key,is_active boolean,removed_at timestamptz);
 insert into matmove_staff_access values('${admin}',true,null),('${adminWithoutProfile}',true,null);
 insert into test_staff_assignments values('${admin}',true,'["kyc"]');
 create function matmove_admin_any(p_sections text[]) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$select exists(select 1 from public.test_staff_assignments a where a.id=auth.uid() and a.is_active and exists(select 1 from unnest(p_sections) s where a.permissions ? s))$$;

 create function ensure_matmove_wallets(p_id uuid) returns void language plpgsql security definer as $$begin insert into wallets(user_id,currency) select p_id,c from unnest(array['SLE','USD']) c where not exists(select 1 from wallets w where w.user_id=p_id and w.currency=c);end;$$;
 insert into auth.users(id,email) values('${rider}','rider@example.com'),('${driver}','driver@example.com'),('${merchant}','merchant@example.com'),('${admin}','admin@example.com'),('${adminWithoutProfile}','invited-admin@example.com');
 insert into profiles(id,email) select id,email from auth.users;
 delete from profiles where id='${adminWithoutProfile}';
 insert into user_roles(profile_id,role) values('${rider}','rider'),('${admin}','admin');
 update profiles set role='admin' where id='${admin}';

 -- Exact legacy trigger supplied from the live database.
 create table admins(id uuid primary key);
 insert into admins values('${admin}');
 create function prevent_unauthorized_profile_role_change() returns trigger language plpgsql security definer set search_path=public,pg_temp as $legacy$
 declare v_caller_id uuid;
 begin
  v_caller_id:=auth.uid();
  if v_caller_id is null then
   if new.role is distinct from old.role then raise exception 'Profile role changes require authorized administration';end if;
   return new;
  end if;
  if new.role is not distinct from old.role then return new;end if;
  if not exists(select 1 from public.admins a where a.id=v_caller_id) then raise exception 'Profile role changes require Admin authorization';end if;
  return new;
 end;
 $legacy$;
 create trigger prevent_unauthorized_profile_role_change before update of role on profiles for each row execute function prevent_unauthorized_profile_role_change();
 grant usage on schema public,auth to authenticated,anon,service_role;
 grant all on profiles,user_roles,kyc_submissions,kyc_documents to authenticated;
 `);
 await assert.rejects(()=>pg.query("update profiles set role='rider' where id=$1",[rider]),/Profile role changes require authorized administration/);
 const migration=await sql();await pg.exec(migration);await pg.exec(migration);
 const multiRoleMigration=await roleFoundation();await pg.exec(multiRoleMigration);await pg.exec(multiRoleMigration);
 const privateIdentityMigration=await privateIdentityLockdown();await pg.exec(privateIdentityMigration);await pg.exec(privateIdentityMigration);
 const session=async id=>pg.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
 const rpc=async(name,args=[])=>{const r=await pg.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) as data`,args.map(v=>Array.isArray(v)||v&&typeof v==='object'?JSON.stringify(v):v));return r.rows[0].data;};
 const files=async(id,types)=>{const docs=[];for(const type of types){const path=`${id}/${type}.jpg`;await pg.query("insert into storage.objects values('kyc-documents',$1,$2) on conflict do nothing",[path,JSON.stringify({size:1234,mimetype:'image/jpeg'})]);docs.push({document_type:type,storage_path:path,file_name:type+'.jpg',file_size_bytes:1});}return docs;};
 return {pg,session,rpc,files};
}
async function withDb(fn){const f=await fixture();try{await fn(f);}finally{await f.pg.close();}}
const details=(phone='+23276000001')=>({firstName:'Test',lastName:'Member',dateOfBirth:'1990-01-01',phone,residentialAddress:'10 Freetown Road',country:'Sierra Leone'});

test('actual schema supports account setup without KYC, preserves Auth email, synchronizes roles and provisions empty wallets',()=>withDb(async f=>{
 await f.session(rider);const s=await f.rpc('matmove_save_customer_account',['rider','76 000 001']);
 assert.deepEqual(s.roles,['rider']);assert.equal(s.activeRole,'rider');assert.equal(s.roleStatuses.rider,'not_started');assert.equal(s.user.email,'rider@example.com');assert.equal(s.user.phone,'+23276000001');assert.equal(s.kycStatus,'not_started');
 const p=(await f.pg.query('select * from profiles where id=$1',[rider])).rows[0];assert.equal(p.role,'rider');assert.equal(customerCapabilities(p).load,true);assert.throws(()=>assertAllowed(p,[],'payout'),/Verify your identity/);assert.throws(()=>assertAllowed(p,[],'transfer'),/Verify your identity/);
 assert.equal((await f.pg.query('select * from wallets where user_id=$1',[rider])).rows.length,2);
 assert.equal((await f.pg.query('select * from kyc_submissions')).rows.length,0);
 await f.rpc('matmove_save_customer_account',['rider','+23276000001']);assert.equal((await f.pg.query('select * from wallets where user_id=$1',[rider])).rows.length,2);
}));

test('role selection rejects administrative access and adds a secondary role without replacing the active role',()=>withDb(async f=>{
 await f.session(rider);await assert.rejects(()=>f.rpc('matmove_save_customer_account',['admin','+23276000001']),/Choose rider/);
 const added=await f.rpc('matmove_save_customer_account',['driver','+23276000001']);assert.deepEqual(added.roles,['rider','driver']);assert.equal(added.activeRole,'rider');
 assert.equal((await f.pg.query('select role from profiles where id=$1',[rider])).rows[0].role,'rider');
 await f.session(admin);await assert.rejects(()=>f.rpc('matmove_save_customer_account',['rider','+23276000004']),/active Admin account cannot create a Customer account/);
 await f.pg.exec(`set role anon`);await assert.rejects(()=>f.rpc('matmove_save_customer_account',['rider','+23276000001']),/permission denied/);
}));

test('rider completion checks owned real uploads, uses storage size and approves once without duplicate documents',()=>withDb(async f=>{
 await f.session(rider);const docs=await f.files(rider,['identity_front','identity_back','selfie']);
 const result=await f.rpc('matmove_submit_customer_kyc',['rider',details(),docs]);assert.equal(result.kyc_status,'submitted');
 await f.session(admin);await f.rpc('matmove_admin_record_verified_identity',[rider,result.kyc_submission_id,'SL-NIN-TEST-00123']);const review=await f.rpc('matmove_review_customer_kyc',[rider,result.kyc_submission_id,0,'approved','']);assert.equal(review.status,'approved');
 await f.session(rider);
 const p=(await f.pg.query('select * from profiles where id=$1',[rider])).rows[0];assert.equal(p.kyc_status,'approved');assert.equal(p.id_card_url,`${rider}/identity_front.jpg`);assert.equal(p.id_card_back_url,`${rider}/identity_back.jpg`);assert.equal(p.selfie_url,`${rider}/selfie.jpg`);assert.doesNotThrow(()=>assertAllowed(p,[],'transfer'));
 assert.deepEqual((await f.pg.query('select distinct file_size_bytes from kyc_documents')).rows,[{file_size_bytes:1234}]);
 await f.rpc('matmove_submit_customer_kyc',['rider',details(),docs]);assert.equal((await f.pg.query('select * from kyc_documents')).rows.length,3);
}));

test('missing, cross-user or incomplete uploads cannot approve a rider and failures roll back account changes',()=>withDb(async f=>{
 await f.session(rider);const docs=await f.files(rider,['identity_front','identity_back','selfie']);
 await assert.rejects(()=>f.rpc('matmove_submit_customer_kyc',['rider',details(),docs.slice(0,2)]),/selfie/);
 await assert.rejects(()=>f.rpc('matmove_submit_customer_kyc',['rider',details(),[{...docs[0],storage_path:`${driver}/front.jpg`},...docs.slice(1)]]),/belonging/);
 await f.pg.query("delete from storage.objects where name=$1",[docs[0].storage_path]);await assert.rejects(()=>f.rpc('matmove_submit_customer_kyc',['rider',details(),docs]),/could not be verified/);
 assert.notEqual((await f.pg.query('select kyc_status from profiles where id=$1',[rider])).rows[0].kyc_status,'approved');assert.equal((await f.pg.query('select * from kyc_submissions')).rows.length,0);
}));

test('drivers and merchants may finish onboarding but all wallet movement remains pending Admin approval',()=>withDb(async f=>{
 for(const [id,role,phone,types] of [[driver,'driver','+23276000002',['identity_front','identity_back','drivers_license_front','selfie']],[merchant,'merchant','+23276000003',['identity_front','identity_back','business_document','selfie']]]){
  await f.session(id);const docs=await f.files(id,types);
  const submissionDetails=role==='merchant'
   ?{...details(phone),businessName:'Test Pharmacy',businessType:'Physical Shop / Location',businessCategory:'Health & Pharmacy',businessSubcategory:'Pharmacy'}
   :details(phone);
  const result=await f.rpc('matmove_submit_customer_kyc',[role,submissionDetails,docs]);assert.equal(result.kyc_status,'submitted');
  const p=(await f.pg.query('select * from profiles where id=$1',[id])).rows[0];assert.equal(customerCapabilities(p).dashboard,true);assert.doesNotThrow(()=>assertAllowed(p,[],'read'));
  if(role==='merchant'){
   const stored=(await f.pg.query('select details from kyc_submissions where id=$1',[result.kyc_submission_id])).rows[0].details;
   assert.equal(stored.businessCategory,'Health & Pharmacy');
   assert.equal(stored.businessSubcategory,'Pharmacy');
   assert.equal(stored.businessType,'Physical Shop / Location');
   assert.equal(p.business_type,'Physical Shop / Location');
  }
  for(const action of ['load','create','payout','transfer'])assert.throws(()=>assertAllowed(p,[],action),/Approval pending/);
  await f.pg.query("update profiles set kyc_status='approved' where id=$1",[id]);p.kyc_status='approved';assert.doesNotThrow(()=>assertAllowed(p,[],'load'));
 }
}));

test('one MatMove identity keeps independent Rider and Driver KYC approvals and switches safely',()=>withDb(async f=>{
 await f.session(rider);
 const account=await f.rpc('matmove_save_customer_account',['rider','+23276000001']);
 assert.equal(account.activeRole,'rider');
 const riderDocs=await f.files(rider,['identity_front','identity_back','selfie']);
 const riderSubmission=await f.rpc('matmove_submit_customer_kyc',['rider',details(),riderDocs]);
 assert.equal(riderSubmission.kyc_status,'submitted');

 await f.session(admin);
 await f.rpc('matmove_admin_record_verified_identity',[rider,riderSubmission.kyc_submission_id,'SL-NIN-TEST-00123']);
 const riderReview=await f.rpc('matmove_review_customer_kyc',[rider,riderSubmission.kyc_submission_id,0,'approved','']);
 assert.equal(riderReview.status,'approved');

 await f.session(rider);
 const driverRole=await f.rpc('matmove_save_customer_account',['driver','+23276000001']);
 assert.deepEqual(driverRole.roles,['rider','driver']);
 assert.equal(driverRole.activeRole,'rider');
 const driverDocs=await f.files(rider,['identity_front','identity_back','drivers_license_front','selfie']);
 const driverSubmission=await f.rpc('matmove_submit_customer_kyc',['driver',details(),driverDocs]);
 assert.equal(driverSubmission.kyc_status,'submitted');
 const afterDriverSubmit=await f.rpc('matmove_customer_me');
 assert.equal(afterDriverSubmit.activeRole,'rider');
 assert.equal(afterDriverSubmit.roleStatuses.rider,'approved');
 assert.equal(afterDriverSubmit.roleStatuses.driver,'submitted');
 assert.equal((await f.pg.query('select kyc_status from profiles where id=$1',[rider])).rows[0].kyc_status,'approved');

 await f.session(admin);
 await f.rpc('matmove_admin_record_verified_identity',[rider,driverSubmission.kyc_submission_id,'SL-NIN-TEST-00123']);
 const driverReview=await f.rpc('matmove_review_customer_kyc',[rider,driverSubmission.kyc_submission_id,0,'approved','']);
 assert.equal(driverReview.status,'approved');
 await f.session(rider);
 const activated=await f.rpc('matmove_set_active_customer_role',['driver']);
 assert.equal(activated.activeRole,'driver');
 assert.deepEqual(activated.roles,['driver','rider']);
 assert.equal(activated.roleStatuses.rider,'approved');
 assert.equal(activated.roleStatuses.driver,'approved');
 const profile=(await f.pg.query('select role,kyc_status from profiles where id=$1',[rider])).rows[0];
 assert.deepEqual(profile,{role:'driver',kyc_status:'approved'});
 assert.equal((await f.pg.query('select count(*)::int as n from user_roles where profile_id=$1',[rider])).rows[0].n,2);
}));


test('KYC cannot be approved before an Admin verifies National ID; the value is encrypted and unique to one MatMove identity',()=>withDb(async f=>{
 await f.session(rider);
 const docs=await f.files(rider,['identity_front','identity_back','selfie']);
 const submission=await f.rpc('matmove_submit_customer_kyc',['rider',details(),docs]);
 await f.session(admin);
 await assert.rejects(()=>f.rpc('matmove_review_customer_kyc',[rider,submission.kyc_submission_id,0,'approved','']),/Admin must verify and record the National ID/);
 const receipt=await f.rpc('matmove_admin_record_verified_identity',[rider,submission.kyc_submission_id,' SL-NIN-UNIQUE-998877 ']);
 assert.equal(receipt.success,true);assert.equal(receipt.maskedNationalId,'••••8877');
 const stored=(await f.pg.query('select national_id_ciphertext,national_id_last_four,source_submission_id from private.matmove_verified_identities where profile_id=$1',[rider])).rows[0];
 assert.equal(stored.national_id_last_four,'8877');assert.equal(stored.source_submission_id,submission.kyc_submission_id);
 assert.notEqual(Buffer.from(stored.national_id_ciphertext).toString('utf8'),'SL-NIN-UNIQUE-998877');
 await f.session(driver);
 await f.rpc('matmove_save_customer_account',['rider','+23276000002']);
 const driverDocs=await f.files(driver,['identity_front','identity_back','selfie']);
 const other=await f.rpc('matmove_submit_customer_kyc',['rider',details('+23276000002'),driverDocs]);
 await f.session(admin);
 await assert.rejects(()=>f.rpc('matmove_admin_record_verified_identity',[driver,other.kyc_submission_id,'SL-NIN-UNIQUE-998877']),/already linked to another MatMove identity/);
}));

test('browser writes cannot forge verification, customer roles or approval receipts',()=>withDb(async f=>{
 await f.session(rider);await f.rpc('matmove_save_customer_account',['rider','+23276000001']);await f.pg.exec('set role authenticated');
 await assert.rejects(()=>f.pg.query("update profiles set kyc_status='approved' where id=$1",[rider]),/authorized server/);
 await assert.rejects(()=>f.pg.query("update profiles set role='driver' where id=$1",[rider]),/authorized server/);
 await assert.rejects(()=>f.pg.query("insert into user_roles values($1,'driver',now())",[rider]),/permission denied/);
 await assert.rejects(()=>f.pg.query("insert into kyc_submissions(profile_id,status) values($1,'approved')",[rider]),/permission denied/);
 await f.pg.exec('reset role');await f.pg.query('update profiles set is_wallet_frozen=true where id=$1',[rider]);
 const p=(await f.pg.query('select * from profiles where id=$1',[rider])).rows[0];assert.throws(()=>assertAllowed(p,[],'load'),e=>e.status===423);
}));

test('active Admin identities without a Customer profile cannot enter onboarding or create a Rider account',()=>withDb(async f=>{
 await f.session(adminWithoutProfile);
 await assert.rejects(()=>f.rpc('matmove_customer_me'),/active Admin account cannot use the Customer Portal/);
 await assert.rejects(()=>f.rpc('matmove_save_customer_account',['rider','+23276000009']),/active Admin account cannot create a Customer account/);
 assert.equal((await f.pg.query('select * from profiles where id=$1',[adminWithoutProfile])).rows.length,0);
}));

test('phone normalization and role resolution reject ambiguous identities and preserve explicit customer membership',()=>{
 assert.equal(normalizeCustomerPhone('076 000 001'),'+23276000001');assert.equal(normalizeCustomerPhone('23276000001'),'+23276000001');
 assert.throws(()=>normalizeCustomerPhone('+232467998'));
 assert.equal(resolveCustomerRole({role:null},[{role:'rider'}]),'rider');assert.equal(resolveCustomerRole({role:'admin'},[{role:'rider'}]),null);assert.equal(resolveCustomerRole({role:'driver'},[{role:'rider'}]),null);
});

test('wallet API reads trusted customer membership and blocks unverified transfers before any provider call',async()=>{
 const db={auth:{getUser:async token=>{assert.equal(token,'token');return {data:{user:{id:rider}},error:null};}},from(table){const rows=table==='user_roles'?[{role:'rider'}]:[];const q={select(){return this;},eq(){return this;},single:async()=>({data:{id:rider,role:null,kyc_status:'not_started',is_wallet_frozen:false},error:null}),then(resolve,reject){return Promise.resolve({data:rows,error:null}).then(resolve,reject);}};return q;}};
 const request=()=>({method:'POST',headers:{authorization:'Bearer token'},body:{}});
 const context=await authorize(request(),'read',{db});assert.equal(context.profile.role,'rider');
 await assert.rejects(()=>authorize(request(),'transfer',{db}),e=>e.status===403&&e.code==='KYC_REQUIRED');
 assert.doesNotThrow(()=>assertAllowed({role:'rider',kyc_status:'not_started'},[],'purchase'));
});


test('existing Admin approval flow preserves document links and synchronizes the reviewed business submission',()=>withDb(async f=>{
 await f.session(driver);const docs=await f.files(driver,['identity_front','identity_back','drivers_license_front','selfie']);
 const result=await f.rpc('matmove_submit_customer_kyc',['driver',details('+23276000002'),docs]);
 assert.equal((await f.pg.query('select license_doc_url from profiles where id=$1',[driver])).rows[0].license_doc_url,`${driver}/drivers_license_front.jpg`);
 await f.session(admin);await f.pg.exec('set role authenticated');
 await f.pg.query("update profiles set kyc_status='approved' where id=$1",[driver]);
 const submission=(await f.pg.query('select * from kyc_submissions where id=$1',[result.kyc_submission_id])).rows[0];
 await assert.rejects(()=>f.pg.query('update profiles set kyc_status=null where id=$1',[driver]),/assigned KYC reviewer/);
 assert.equal(submission.status,'approved');assert.equal(submission.reviewer_id,admin);assert.ok(submission.reviewed_at);
 await assert.rejects(()=>f.pg.query("update profiles set role='merchant' where id=$1",[driver]),/authorized server/);
 await assert.rejects(()=>f.pg.query('update profiles set is_wallet_frozen=true where id=$1',[driver]),/authorized server/);
 await f.pg.query("update profiles set kyc_status='resubmission_required' where id=$1",[driver]);
 const rejected=(await f.pg.query('select * from kyc_submissions where id=$1',[result.kyc_submission_id])).rows[0];assert.equal(rejected.status,'rejected');assert.match(rejected.rejection_reason,/Resubmission required/);
}));

test('deactivated or unassigned staff cannot approve KYC, and a skipped KYC record cannot be approved from the old screen',()=>withDb(async f=>{
 await f.session(driver);await f.rpc('matmove_submit_customer_kyc',['driver',details('+23276000002'),await f.files(driver,['identity_front','identity_back','drivers_license_front','selfie'])]);
 await f.session(admin);await f.pg.query("update test_staff_assignments set permissions='[]' where id=$1",[admin]);await f.pg.exec('set role authenticated');
 await assert.rejects(()=>f.pg.query("update profiles set kyc_status='approved' where id=$1",[driver]),/assigned KYC reviewer/);
 await f.pg.exec('reset role');await f.pg.query("update test_staff_assignments set permissions=$1::jsonb,is_active=false where id=$2",[JSON.stringify(["kyc"]),admin]);await f.pg.exec('set role authenticated');
 await assert.rejects(()=>f.pg.query("update profiles set kyc_status='approved' where id=$1",[driver]),/assigned KYC reviewer/);
 await f.pg.exec('reset role');await f.pg.query('update test_staff_assignments set is_active=true where id=$1',[admin]);await f.pg.exec('set role authenticated');
 await assert.rejects(()=>f.pg.query("update profiles set kyc_status='approved' where id=$1",[merchant]),/submitted verification record/);
}));


test('legacy role trigger accepts secured onboarding with a real browser role and blocks direct changes, even for a legacy admin row',()=>withDb(async f=>{
 await f.session(driver);await f.pg.exec('set role authenticated');
 const result=await f.rpc('matmove_save_customer_account',['driver','+23276000002']);assert.deepEqual(result.roles,['driver']);assert.equal(result.activeRole,'driver');
 const added=await f.rpc('matmove_save_customer_account',['merchant','+23276000002']);assert.deepEqual(added.roles,['driver','merchant']);assert.equal(added.activeRole,'driver');
 await f.rpc('matmove_save_customer_account',['merchant','+23276000002']);
 await assert.rejects(()=>f.pg.query("update profiles set role='admin' where id=$1",[driver]),/authorized server/);
 await f.session(admin);
 await assert.rejects(()=>f.pg.query("update profiles set role='merchant' where id=$1",[driver]),/authorized server/);
 await f.pg.exec('reset role');
 const guard=(await f.pg.query("select prosecdef from pg_proc where oid='public.prevent_unauthorized_profile_role_change()'::regprocedure")).rows[0];assert.equal(guard.prosecdef,false);
 // Isolate the legacy guard to confirm it is safe even without the second onboarding guard.
 await f.pg.exec('alter table profiles disable trigger matmove_customer_protect_approval;set role authenticated');
 await assert.rejects(()=>f.pg.query("update profiles set role='merchant' where id=$1",[driver]),/authorized server function/);
 await f.pg.query('update profiles set role=role where id=$1',[driver]);
 await f.pg.exec('reset role;alter table profiles enable trigger matmove_customer_protect_approval');
}));

test('customer account setup ignores blank and malformed legacy phone values while preserving valid duplicate protection',()=>withDb(async f=>{
 const migration=await readFile(new URL('../supabase/migrations/20261113182731_matmove_customer_phone_duplicate_check_safe_v1.sql',import.meta.url),'utf8');
 await f.pg.exec(migration);
 const legacyA='66666666-6666-4666-8666-666666666666',legacyB='77777777-7777-4777-8777-777777777777',validOwner='88888888-8888-4888-8888-888888888888';
 await f.pg.query("insert into auth.users(id,email) values($1,'legacy-a@example.com'),($2,'legacy-b@example.com'),($3,'valid-owner@example.com')",[legacyA,legacyB,validOwner]);
 await f.pg.query("insert into profiles(id,email,phone,phone_number) values($1,'legacy-a@example.com','not-a-phone',null),($2,'legacy-b@example.com','',null),($3,'valid-owner@example.com','+23277000009','+23277000009')",[legacyA,legacyB,validOwner]);
 await f.session(merchant);
 const result=await f.rpc('matmove_save_customer_account',['merchant','+232 76 205 468']);
 assert.equal(result.user.phone,'+23276205468');
 assert.deepEqual(result.roles,['merchant']);
 assert.equal((await f.pg.query("select count(*)::int as n from wallets where user_id=$1",[merchant])).rows[0].n,2);
 const match=(await f.pg.query("select public.matmove_customer_phone_match('not-a-phone') as malformed, public.matmove_customer_phone_match('') as blank, public.matmove_customer_phone_match('+232 76 205 468') as valid")).rows[0];
 assert.equal(match.malformed,null);assert.equal(match.blank,null);assert.equal(match.valid,'+23276205468');
 await f.session(driver);
 await assert.rejects(()=>f.rpc('matmove_save_customer_account',['driver','077 000 009']),/already registered/);
 await assert.rejects(()=>f.rpc('matmove_save_customer_account',['driver','+232 467 998']),/valid phone number/);
}));


test('role-scoped KYC drafts and review audit are RLS-isolated with no direct client grants',()=>withDb(async f=>{
 const rows=(await f.pg.query(`
  select n.nspname as schema_name,c.relname,c.relrowsecurity,
   has_table_privilege('anon', format('%I.%I',n.nspname,c.relname), 'select') as anon_select,
   has_table_privilege('anon', format('%I.%I',n.nspname,c.relname), 'insert') as anon_insert,
   has_table_privilege('anon', format('%I.%I',n.nspname,c.relname), 'update') as anon_update,
   has_table_privilege('anon', format('%I.%I',n.nspname,c.relname), 'delete') as anon_delete,
   has_table_privilege('authenticated', format('%I.%I',n.nspname,c.relname), 'select') as authenticated_select,
   has_table_privilege('authenticated', format('%I.%I',n.nspname,c.relname), 'insert') as authenticated_insert,
   has_table_privilege('authenticated', format('%I.%I',n.nspname,c.relname), 'update') as authenticated_update,
   has_table_privilege('authenticated', format('%I.%I',n.nspname,c.relname), 'delete') as authenticated_delete,
   has_table_privilege('service_role', format('%I.%I',n.nspname,c.relname), 'select') as service_role_select,
   has_table_privilege('service_role', format('%I.%I',n.nspname,c.relname), 'insert') as service_role_insert,
   has_table_privilege('service_role', format('%I.%I',n.nspname,c.relname), 'update') as service_role_update,
   has_table_privilege('service_role', format('%I.%I',n.nspname,c.relname), 'delete') as service_role_delete
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where (n.nspname='public' and c.relname in ('matmove_kyc_drafts','matmove_kyc_review_events'))
     or (n.nspname='private' and c.relname='matmove_verified_identities')
  order by n.nspname,c.relname
 `)).rows;
 assert.equal(rows.length,3);
 for(const row of rows){
  assert.equal(row.relrowsecurity,true,row.relname+' must have row-level security enabled');
  for(const role of ['anon','authenticated','service_role']){
   for(const privilege of ['select','insert','update','delete']){
    assert.equal(row[role+'_'+privilege],false,row.relname+' must not grant direct '+privilege.toUpperCase()+' to '+role);
   }
  }
 }
}));

test('legacy National ID fields are removed from customer KYC drafts before local caching and saving', async () => {
  const source = await readFile(new URL('../src/pages/OnboardingPages.tsx', import.meta.url), 'utf8');
  assert.match(source, /LEGACY_IDENTITY_DRAFT_FIELDS = \['idNumber','nationalId','national_id','nin'\]/);
  assert.match(source, /function sanitizeIdentityDraft\(value: unknown\)/);
  assert.match(source, /delete sanitized\[field\]/);
  assert.match(source, /if \(key === 'ob_identity'\)/);
  assert.match(source, /sessionStorage\.setItem\(key, JSON\.stringify\(identity\.value\)\)/);
  assert.match(source, /removedLegacyIdentityFields/);
  assert.match(source, /savedDigest\.current = restore && !removedLegacyIdentityFields/);
});


test('merchant onboarding captures business classification separately from the existing infrastructure choice', async () => {
  const source = await readFile(new URL('../src/pages/OnboardingPages.tsx', import.meta.url), 'utf8');
  const taxonomy = await readFile(new URL('../src/lib/merchantBusinessCategories.ts', import.meta.url), 'utf8');
  const types = await readFile(new URL('../src/types/index.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('MERCHANT_BUSINESS_CATEGORIES'));
  assert.ok(taxonomy.includes("'Restaurants & Food Service': ['Restaurant', 'Fast food'"));
  assert.ok(taxonomy.includes("'Health & Pharmacy': ['Pharmacy'"));
  assert.ok(taxonomy.includes("'Electronics & Technology'"));
  assert.ok(source.includes('Select business category'));
  assert.ok(source.includes('Select business subcategory'));
  assert.ok(source.includes("businessCategory: merchant.businessCategory || ''"));
  assert.ok(source.includes("businessSubcategory: merchant.businessSubcategory || ''"));
  assert.ok(source.includes("businessType: merchant.infrastructure || ''"));
  assert.ok(source.includes('Choose a business category and subcategory to continue'));
  assert.ok(source.includes('Describe your business so customers can find it in the right category'));
  assert.ok(types.includes('businessCategory: string'));
  assert.ok(types.includes('businessSubcategory: string'));
  assert.ok(source.includes('Physical Shop / Location'));
  assert.ok(source.includes('Digital / Online Only'));
});
