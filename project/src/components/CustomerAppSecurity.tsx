import {useCallback,useEffect,useState} from 'react';
import {Fingerprint,KeyRound,LoaderCircle,LockKeyhole,ShieldCheck,Unlock} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {customerPasscode,publishCustomerPasscodeStatus,type Receipt} from '@/lib/customerPasscode';
import {PasskeySecurity} from '@/components/AccountProfile';

type LockUpdate={
 userId:string;
 configured:boolean;
 digits:number;
 enabled:boolean;
 ok:boolean;
 code:string;
 attemptsRemaining:number;
 retryAfterSeconds:number;
};

function numeric(value:string,max=10){return value.replace(/[^0-9]/g,'').slice(0,max);}

export default function CustomerAppSecurity({userId}:{userId:string}){
 const [status,setStatus]=useState<Receipt|null>(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [toggleIntent,setToggleIntent]=useState<boolean|null>(null);
 const [currentPin,setCurrentPin]=useState('');
 const [setupOpen,setSetupOpen]=useState(false);
 const [newPin,setNewPin]=useState('');
 const [confirmPin,setConfirmPin]=useState('');
 const [changeOpen,setChangeOpen]=useState(false);
 const [changeCurrent,setChangeCurrent]=useState('');
 const [changeNew,setChangeNew]=useState('');
 const [changeConfirm,setChangeConfirm]=useState('');

 const reload=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const session=await supabase.auth.getSession();
   if(session.error||session.data.session?.user.id!==userId)throw new Error('Your sign-in changed. Reopen Security.');
   const receipt=await customerPasscode(userId,'status');
   if(receipt.userId!==userId)throw new Error('The passcode settings could not be verified.');
   setStatus(receipt);
  }catch(err){
   setStatus(null);
   setError(err instanceof Error?err.message:'Security settings are unavailable. Try again.');
  }finally{setLoading(false);}
 },[userId]);

 useEffect(()=>{void reload();},[reload]);

 function beginToggle(next:boolean){
  setError('');setNotice('');setToggleIntent(null);setCurrentPin('');
  if(!status)return;
  if(next===status.enabled)return;
  if(!status.configured){
   if(next){setSetupOpen(true);setNewPin('');setConfirmPin('');}
   return;
  }
  setToggleIntent(next);
 }

 async function confirmToggle(){
  if(toggleIntent===null||busy||!status)return;
  if(!/^\d{4,10}$/.test(currentPin)||currentPin.length!==status.digits){
   setError(`Enter your current ${status.digits}-digit passcode to confirm this change.`);return;
  }
  setBusy(true);setError('');setNotice('');
  try{
   const before=await supabase.auth.getSession();
   if(before.error||before.data.session?.user.id!==userId)throw new Error('Your sign-in changed. Reopen Security.');
   const {data,error:rpcError}=await supabase.rpc('matmove_customer_passcode_app_lock_set',{
    p_enabled:toggleIntent,p_pin:currentPin
   });
   if(rpcError)throw rpcError;
   const after=await supabase.auth.getSession();
   if(after.error||after.data.session?.user.id!==userId)throw new Error('Your sign-in changed. Sign in again.');
   const result=data as LockUpdate|null;
   if(result?.userId!==userId||typeof result.configured!=='boolean'||typeof result.enabled!=='boolean'||
      typeof result.ok!=='boolean'||typeof result.code!=='string'||!Number.isInteger(result.attemptsRemaining)||
      !Number.isInteger(result.retryAfterSeconds))throw new Error('MatMove could not confirm this security change. Reload Security.');
   if(!result.ok){
    if(result.code==='cooldown')throw new Error(`Too many attempts. Try again in ${result.retryAfterSeconds} seconds.`);
    throw new Error(`That passcode was not accepted. ${result.attemptsRemaining} attempts remaining.`);
   }
   if(result.enabled!==toggleIntent||!result.configured)throw new Error('The app-lock setting did not match your choice. Reload Security.');
   const receipt=await customerPasscode(userId,'status');
   if(receipt.enabled!==toggleIntent)throw new Error('The saved app-lock setting could not be confirmed. Reload Security.');
   setStatus(receipt);publishCustomerPasscodeStatus(receipt);
   setNotice(receipt.enabled?'App passcode is on. MatMove will lock when you leave the app.':'App passcode is off. Your saved passcode remains available to turn it on again.');
   setToggleIntent(null);setCurrentPin('');
  }catch(err){
   setError(err instanceof Error?err.message:'The app-lock setting could not be saved.');
  }finally{setBusy(false);}
 }

 async function createAndEnable(){
  if(busy)return;
  if(!/^\d{6,9}$/.test(newPin)||newPin!==confirmPin){
   setError('Enter and confirm the same 6–9 digit passcode.');return;
  }
  setBusy(true);setError('');setNotice('');
  try{
   const receipt=await customerPasscode(userId,'create',null,newPin);
   if(!receipt.ok||receipt.code!=='saved'||!receipt.configured||!receipt.enabled)
    throw new Error(receipt.code==='already_configured'?'A passcode is already saved. Reload Security.':'MatMove did not confirm the new app passcode.');
   setStatus(receipt);publishCustomerPasscodeStatus(receipt);
   setSetupOpen(false);setNewPin('');setConfirmPin('');
   setNotice('Your app passcode is saved and enabled.');
  }catch(err){setError(err instanceof Error?err.message:'Your passcode could not be saved.');}
  finally{setBusy(false);}
 }

 async function changePasscode(){
  if(busy||!status)return;
  if(!/^\d{4,10}$/.test(changeCurrent)||changeCurrent.length!==status.digits){
   setError(`Enter your current ${status.digits}-digit passcode.`);return;
  }
  if(!/^\d{6,9}$/.test(changeNew)||changeNew!==changeConfirm){
   setError('Enter and confirm the same new 6–9 digit passcode.');return;
  }
  setBusy(true);setError('');setNotice('');
  try{
   const receipt=await customerPasscode(userId,'change',changeCurrent,changeNew);
   if(!receipt.ok||receipt.code!=='saved'||!receipt.configured)throw new Error('MatMove did not confirm the passcode change.');
   setStatus(receipt);publishCustomerPasscodeStatus(receipt);
   setChangeOpen(false);setChangeCurrent('');setChangeNew('');setChangeConfirm('');
   setNotice('Your app passcode has been changed.');
  }catch(err){setError(err instanceof Error?err.message:'Your passcode could not be changed.');}
  finally{setBusy(false);}
 }

 return <div className="mm-security-page space-y-4">
  <section className="mm-security-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="mm-app-passcode-title">
   <div className="flex items-start gap-3">
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800"><LockKeyhole size={21}/></span>
    <div className="min-w-0 flex-1">
     <div className="flex flex-wrap items-center gap-2"><h2 id="mm-app-passcode-title" className="text-base font-black text-slate-900">App passcode</h2>
      {!loading&&status&&<span className={status.enabled?'rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800':'rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-extrabold text-slate-700'}>{status.enabled?'On':'Off'}</span>}
     </div>
     <p className="mt-1 text-sm leading-5 text-slate-600">Choose whether MatMove asks for your passcode when you return to the app. This is separate from your account password and never changes wallet or payment security.</p>
    </div>
   </div>

   {loading?<p role="status" className="mt-4 flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin"/>Checking your passcode settings…</p>:
    status?<>
     <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
      <span className="min-w-0"><b className="block text-sm text-slate-900">Require app passcode</b><small className="mt-0.5 block text-xs text-slate-600">{status.configured?(status.enabled?'The app locks when it is sent to the background.':'Your passcode is saved but the app lock is disabled.'):'Create a passcode to turn on the app lock.'}</small></span>
      <button type="button" role="switch" aria-label="App passcode" aria-checked={status.enabled} disabled={busy||(!status.configured&&!status.enabled)} onClick={()=>beginToggle(!status.enabled)} className={`relative h-8 w-14 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${status.enabled?'bg-emerald-700':'bg-slate-300'}`}>
       <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-transform ${status.enabled?'translate-x-7':'translate-x-1'}`}/>
      </button>
     </div>
     {!status.configured&&<button type="button" disabled={busy} onClick={()=>{setSetupOpen(true);setError('');}} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-bold text-white disabled:opacity-50"><KeyRound size={16}/>Set up and enable</button>}
     {status.configured&&<button type="button" disabled={busy} onClick={()=>{setChangeOpen(v=>!v);setToggleIntent(null);setError('');setNotice('');}} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-700 disabled:opacity-50"><KeyRound size={15}/>{changeOpen?'Close change passcode':'Change passcode'}</button>}
    </>:<button type="button" onClick={()=>void reload()} className="mt-4 min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-700">Reload security settings</button>
   }

   {toggleIntent!==null&&<div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
    <h3 className="text-sm font-bold text-slate-900">{toggleIntent?'Turn on app passcode':'Turn off app passcode'}</h3>
    <p className="mt-1 text-xs leading-5 text-slate-700">Enter your current passcode to confirm this change. Your saved passcode will not be deleted.</p>
    <label className="mt-3 block text-xs font-semibold text-slate-700">Current passcode
     <input type="password" inputMode="numeric" autoComplete="one-time-code" maxLength={status?.digits||10} value={currentPin} onChange={e=>setCurrentPin(numeric(e.target.value,status?.digits||10))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-center text-lg tracking-[.35em] text-slate-900 outline-none focus:border-emerald-600" placeholder="Enter your PIN"/>
    </label>
    <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy||!status||currentPin.length!==status.digits} onClick={()=>void confirmToggle()} className="min-h-10 rounded-xl bg-emerald-800 px-4 text-sm font-bold text-white disabled:opacity-50">{busy?'Verifying…':toggleIntent?'Turn on':'Turn off'}</button><button type="button" disabled={busy} onClick={()=>{setToggleIntent(null);setCurrentPin('');}} className="min-h-10 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700">Cancel</button></div>
   </div>}

   {setupOpen&&<div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
    <h3 className="text-sm font-bold text-slate-900">Create your app passcode</h3>
    <p className="mt-1 text-xs leading-5 text-slate-700">Choose a private 6–9 digit PIN. It is stored as a secure hash and used only for your MatMove app lock.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
     <label className="block text-xs font-semibold text-slate-700">New passcode
      <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={9} value={newPin} onChange={e=>setNewPin(numeric(e.target.value,9))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-center text-lg tracking-[.3em] text-slate-900 outline-none focus:border-emerald-600"/>
     </label>
     <label className="block text-xs font-semibold text-slate-700">Confirm passcode
      <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={9} value={confirmPin} onChange={e=>setConfirmPin(numeric(e.target.value,9))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-center text-lg tracking-[.3em] text-slate-900 outline-none focus:border-emerald-600"/>
     </label>
    </div>
    <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy||!/^\d{6,9}$/.test(newPin)||newPin!==confirmPin} onClick={()=>void createAndEnable()} className="min-h-10 rounded-xl bg-emerald-800 px-4 text-sm font-bold text-white disabled:opacity-50">{busy?'Saving…':'Save and enable passcode'}</button><button type="button" disabled={busy} onClick={()=>{setSetupOpen(false);setNewPin('');setConfirmPin('');}} className="min-h-10 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700">Cancel</button></div>
   </div>}

   {changeOpen&&status?.configured&&<div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
    <h3 className="text-sm font-bold text-slate-900">Change app passcode</h3>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
     <label className="block text-xs font-semibold text-slate-700">Current
      <input type="password" inputMode="numeric" autoComplete="current-password" maxLength={status.digits} value={changeCurrent} onChange={e=>setChangeCurrent(numeric(e.target.value,status.digits))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-center text-lg tracking-widest text-slate-900"/>
     </label>
     <label className="block text-xs font-semibold text-slate-700">New (6–9 digits)
      <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={9} value={changeNew} onChange={e=>setChangeNew(numeric(e.target.value,9))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-center text-lg tracking-widest text-slate-900"/>
     </label>
     <label className="block text-xs font-semibold text-slate-700">Confirm
      <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={9} value={changeConfirm} onChange={e=>setChangeConfirm(numeric(e.target.value,9))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-center text-lg tracking-widest text-slate-900"/>
     </label>
    </div>
    <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy||changeCurrent.length!==status.digits||!/^\d{6,9}$/.test(changeNew)||changeNew!==changeConfirm} onClick={()=>void changePasscode()} className="min-h-10 rounded-xl bg-emerald-800 px-4 text-sm font-bold text-white disabled:opacity-50">{busy?'Saving…':'Save new passcode'}</button><button type="button" disabled={busy} onClick={()=>{setChangeOpen(false);setChangeCurrent('');setChangeNew('');setChangeConfirm('');}} className="min-h-10 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700">Cancel</button></div>
   </div>}
   {error&&<p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
   {notice&&<p role="status" className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><ShieldCheck size={16}/>{notice}</p>}
   <p className="mt-3 text-[11px] leading-5 text-slate-500">Your account password, wallet verification and payment confirmations are unchanged when this app-lock setting is off.</p>
  </section>

  <section aria-labelledby="mm-biometric-security-title" className="mm-security-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
   <div className="mb-3 flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-800"><Fingerprint size={21}/></span><div><h2 id="mm-biometric-security-title" className="text-base font-black text-slate-900">Biometrics</h2><p className="mt-1 text-sm leading-5 text-slate-600">Manage Face ID, fingerprint or device passkey sign-in.</p></div></div>
   <PasskeySecurity userId={userId}/>
  </section>
 </div>;
}
