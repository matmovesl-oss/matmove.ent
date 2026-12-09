import {useCallback,useEffect,useRef,useState} from 'react';
import {Camera,Loader2,RefreshCw,UserCircle,Fingerprint,UploadCloud} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {beginProfilePhotoPicker} from '@/lib/profilePhotoPicker';

const BUCKET='matmove-profile-photos';
const EVENT='matmove:account-presentation';
async function deadline<T>(operation:PromiseLike<T>,milliseconds=15000):Promise<T>{
 let timer=0;
 try{return await Promise.race([Promise.resolve(operation),new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(new Error('The request timed out. Reload your saved profile before retrying.')),milliseconds);})]);}
 finally{window.clearTimeout(timer);}
}
type Presentation={user_id:string;display_name:string|null;photo_path:string|null;version:number};
export function validatePresentation(value:any,userId:string):Presentation{
 if(value?.user_id!==userId||!Number.isSafeInteger(value.version)||value.version<0||
  !(value.display_name===null||typeof value.display_name==='string'&&value.display_name.length<=60)||
  !(value.photo_path===null||typeof value.photo_path==='string'&&value.photo_path.startsWith(`${userId}/`)&&new RegExp(`^${userId}/[0-9a-f-]{36}\\.(jpg|jpeg|png|webp)$`).test(value.photo_path)))throw new Error('Your profile response could not be verified. Reload it before editing.');
 return value as Presentation;
}
async function sameUser(userId:string){
 const {data,error}=await deadline(supabase.auth.getSession());
 if(error||data.session?.user.id!==userId)throw new Error('Your sign-in changed. Reopen your account.');
}
function usePresentation(userId:string){
 const [record,setRecord]=useState<Presentation|null>(null),[photoUrl,setPhotoUrl]=useState('');
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[photoError,setPhotoError]=useState('');
 const mounted=useRef(false),epoch=useRef(0),current=useRef(userId),controller=useRef<AbortController|null>(null);current.current=userId;
 const reload=useCallback(async()=>{
  const token=++epoch.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;
  const valid=()=>mounted.current&&current.current===userId&&epoch.current===token;
  setLoading(true);setError('');setPhotoError('');
  const timeout=window.setTimeout(()=>abort.abort(),15000);
  try{
   await sameUser(userId);if(!valid())return;
   const {data,error:rpcError}=await deadline(supabase.rpc('matmove_account_presentation_me').abortSignal(abort.signal));
   if(rpcError)throw rpcError;if(abort.signal.aborted)throw new Error('Profile loading timed out. Please retry.');
   const next=validatePresentation(data,userId);let url='',photoIssue='';
   if(next.photo_path){
    try{
     const signed=await deadline(supabase.storage.from(BUCKET).createSignedUrl(next.photo_path,600),8000);
     if(signed.error)throw signed.error;
     if(!signed.data?.signedUrl)throw new Error('Your profile photo could not be loaded.');
     url=signed.data.signedUrl;
    }catch{photoIssue='Your saved photo could not be loaded. You can replace it, remove it, or reload your profile.';}
   }
   await sameUser(userId);
   if(valid()&&!abort.signal.aborted){setRecord(next);setPhotoUrl(url);setPhotoError(photoIssue);}
   else if(valid())throw new Error('Profile loading timed out. Please retry.');
  }catch(err:any){if(valid()){setError(err.message||'Your profile could not be loaded.');setPhotoUrl('');}}
  finally{window.clearTimeout(timeout);if(valid())setLoading(false);}
 },[userId]);
 useEffect(()=>{
  mounted.current=true;setRecord(null);setPhotoUrl('');void reload();
  const changed=(event:Event)=>{if((event as CustomEvent).detail?.userId===userId)void reload();};
  const refresh=()=>{if(document.visibilityState==='visible')void reload();};
  window.addEventListener(EVENT,changed);document.addEventListener('visibilitychange',refresh);
  const timer=window.setInterval(refresh,300000);
  return()=>{mounted.current=false;epoch.current++;controller.current?.abort();window.clearInterval(timer);window.removeEventListener(EVENT,changed);document.removeEventListener('visibilitychange',refresh);};
 },[userId,reload]);
 return{record:record?.user_id===userId?record:null,photoUrl:record?.user_id===userId?photoUrl:'',loading,error,photoError,reload};
}
function Photo({url,size='small',onImageError}:{url:string;size?:'small'|'large';onImageError?:()=>void}){
 const [failed,setFailed]=useState('');
 const sizeClass=size==='large'?'h-20 w-20':'h-10 w-10';
 return <span className={'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-50 text-emerald-700 '+sizeClass}>{url&&failed!==url?<img src={url} alt="Your profile photo" className="h-full w-full object-cover" referrerPolicy="no-referrer" onError={()=>{setFailed(url);onImageError?.();}}/>:<UserCircle size={size==='large'?48:28}/>}</span>;
}
export function AccountIdentity({userId,fallbackName}:{userId:string;fallbackName:string}){
 const {record,photoUrl,reload}=usePresentation(userId);
 return <><span className="min-w-0"><b className="block text-sm text-slate-900">Profile</b><span className="block max-w-48 truncate text-xs text-slate-500">{record?.display_name||fallbackName}</span></span><Photo url={photoUrl} onImageError={()=>void reload()}/></>;
}
export async function prepareProfilePhoto(file:File):Promise<Blob>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<=0||file.size>5*1024*1024)throw new Error('Choose a JPG, PNG or WebP photo up to 5 MB.');
 const objectUrl=URL.createObjectURL(file);
 try{
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const element=new Image();element.onload=()=>resolve(element);element.onerror=()=>reject(new Error('This photo could not be decoded. Choose another image.'));element.src=objectUrl;});
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth>12000||image.naturalHeight>12000)throw new Error('Choose a smaller photo with valid dimensions.');
  const scale=Math.min(1,1024/Math.max(image.naturalWidth,image.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const context=canvas.getContext('2d');if(!context)throw new Error('Photo editing is unavailable in this browser.');
  context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Photo conversion failed.')),'image/jpeg',0.86));
  if(blob.size>2097152)throw new Error('Choose a smaller photo. The prepared photo must be 2 MB or smaller.');
  return blob;
 }finally{URL.revokeObjectURL(objectUrl);}
}

type PasskeyEntry = { id: string; friendly_name?: string | null; created_at?: string; last_used_at?: string | null };

export function PasskeySecurity({userId}:{userId:string}) {
 const [supported,setSupported]=useState(false);
 const [passkeys,setPasskeys]=useState<PasskeyEntry[]>([]);
 const [loading,setLoading]=useState(false);
 const [expanded,setExpanded]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState(false);
 const [confirming,setConfirming]=useState('');
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [passkeyDisabled,setPasskeyDisabled]=useState(false);
 const secureBrowser=typeof window!=='undefined'&&window.isSecureContext&&typeof window.PublicKeyCredential!=='undefined'&&!!navigator.credentials;

 const reload=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const {data:{session},error:sessionError}=await supabase.auth.getSession();
   if(sessionError||session?.user.id!==userId)throw new Error('Your sign-in changed. Reopen account security.');
   const {data,error:listError}=await supabase.auth.passkey.list();
   if(listError)throw listError;
   setPasskeys(Array.isArray(data)?data as PasskeyEntry[]:[]);
  }catch(err:any){if(err?.code==='passkey_disabled'||/passkey_disabled/i.test(err?.message||'')){setPasskeyDisabled(true);setError('');setNotice('Device passkeys are not enabled for MatMove yet. Your MatMove account password remains available.');}else setError(err?.message||'Registered passkeys could not be loaded.');}
  finally{setLoading(false);setLoaded(true);}
 },[userId]);

 useEffect(()=>{setSupported(secureBrowser);},[secureBrowser]);
 const toggleSecurity=()=>{const next=!expanded;setExpanded(next);if(next&&secureBrowser&&!loaded)void reload();};

 const register=async()=>{
  if(busy||!secureBrowser)return;
  setBusy(true);setError('');setNotice('');
  try{
   const {data,error:registerError}=await supabase.auth.registerPasskey();
   if(registerError)throw registerError;
   await reload();
   setPasskeyDisabled(false);setNotice(data?.friendly_name?'Passkey registered: '+data.friendly_name+'. You can now use your device to sign in.':'Passkey registered. You can now use your device to sign in.');
  }catch(err:any){if(err?.code==='passkey_disabled'||/passkey_disabled/i.test(err?.message||'')){setPasskeyDisabled(true);setError('');setNotice('Device passkeys are not enabled for MatMove yet. Your MatMove account password remains available.');}else setError(err?.name==='NotAllowedError'||err?.name==='AbortError'?'Device verification was cancelled. No passkey was added.':(err?.message||'This device could not register a passkey.'));}
  finally{setBusy(false);}
 };

 const remove=async(id:string)=>{
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const {data:{session},error:sessionError}=await supabase.auth.getSession();
   if(sessionError||session?.user.id!==userId)throw new Error('Your sign-in changed. Reopen account security.');
   const {error:deleteError}=await supabase.auth.passkey.delete({passkeyId:id});
   if(deleteError)throw deleteError;
   setConfirming('');await reload();setNotice('This device passkey has been removed. Your password and other sign-in methods are unchanged.');
  }catch(err:any){setError(err?.message||'This passkey could not be removed.');}
  finally{setBusy(false);}
 };

 return <section aria-labelledby="mm-passkey-title" className="mb-3 overflow-hidden rounded-2xl border border-slate-200 bg-white">
  <button type="button" onClick={toggleSecurity} aria-expanded={expanded} className="flex min-h-[48px] w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600">
   <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800"><Fingerprint size={17}/></span>
   <span className="min-w-0 flex-1"><b id="mm-passkey-title" className="block text-sm font-bold text-slate-900">Passkeys</b><small className="mt-0.5 block text-xs text-slate-500">Face ID or fingerprint on this device</small></span>
   <span className="text-xs font-bold text-emerald-800">{expanded?'Close':'Set up'}</span>
  </button>
  {expanded&&<div className="border-t border-slate-100 p-4">
   <p className="text-sm leading-5 text-slate-600">Set up a passkey for secure sign-in. Your device may confirm with Face ID, fingerprint or its screen lock; biometric data stays on your device.</p>
   {!supported?<p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">This browser or device does not support passkeys here. You can still sign in with your MatMove account password.</p>:<>
    <div className="mt-3 flex flex-wrap items-center gap-2">
     <button type="button" onClick={()=>void register()} disabled={busy||loading||passkeyDisabled} className="min-h-10 rounded-xl bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?'Please wait…':passkeyDisabled?'Not available':'Enable on this device'}</button>
     <button type="button" onClick={()=>void reload()} disabled={busy||loading} className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-700 disabled:opacity-50">Refresh</button>
    </div>
    <div className="mt-3 space-y-2">
     <div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Saved devices</p><span className="text-xs text-slate-500">{passkeys.length}</span></div>
     {loading?<p role="status" className="text-sm text-slate-500">Checking devices…</p>:passkeys.length===0?<p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">No device sign-in has been enabled yet.</p>:passkeys.map(item=><div key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-800"><Fingerprint size={18}/></span>
      <span className="min-w-0 flex-1"><b className="block truncate text-sm text-slate-900">{item.friendly_name||'MatMove device'}</b><span className="block text-xs text-slate-500">Added {item.created_at?new Date(item.created_at).toLocaleDateString():'date unavailable'}</span></span>
      {confirming===item.id?<span className="flex gap-2"><button type="button" onClick={()=>void remove(item.id)} disabled={busy} className="min-h-9 rounded-lg bg-red-600 px-3 text-xs font-bold text-white disabled:opacity-50">Remove</button><button type="button" onClick={()=>setConfirming('')} disabled={busy} className="min-h-9 rounded-lg border px-3 text-xs font-bold">Keep</button></span>:<button type="button" onClick={()=>setConfirming(item.id)} disabled={busy} className="min-h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700">Remove</button>}
     </div>)}
    </div>
   </>}
   {error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
   {notice&&<p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  </div>}
 </section>;
}

export default function AccountProfile({userId,showPasskey=true,showDisplayName=true}:{userId:string;showPasskey?:boolean;showDisplayName?:boolean}){
 const {record,photoUrl,loading,error,photoError,reload}=usePresentation(userId);
 const [name,setName]=useState(''),[version,setVersion]=useState(0),[photo,setPhoto]=useState<Blob|null>(null),[preview,setPreview]=useState('');
 const [removePhoto,setRemovePhoto]=useState(false),[busy,setBusy]=useState(false),[failure,setFailure]=useState(''),[notice,setNotice]=useState('');
 const pickerDone=useRef<(()=>void)|null>(null);
 const cameraInput=useRef<HTMLInputElement|null>(null),fileInput=useRef<HTMLInputElement|null>(null);
 const dirty=useRef(false),mutex=useRef(false),mounted=useRef(false),current=useRef(userId),uploaded=useRef('');current.current=userId;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;pickerDone.current?.();};},[]);
 useEffect(()=>{if(record&&!dirty.current){setName(record.display_name||'');setVersion(record.version);setRemovePhoto(false);}},[record]);
 useEffect(()=>{if(!photo){setPreview('');return;}const url=URL.createObjectURL(photo);setPreview(url);return()=>URL.revokeObjectURL(url);},[photo]);
 async function choose(file:File){
  if(mutex.current)return;mutex.current=true;setBusy(true);setFailure('');setNotice('');const actor=userId;
  try{const blob=await prepareProfilePhoto(file);if(mounted.current&&current.current===actor){setPhoto(blob);setRemovePhoto(false);dirty.current=true;uploaded.current='';}}
  catch(err:any){if(mounted.current&&current.current===actor)setFailure(err.message||'Could not prepare your photo.');}
  finally{mutex.current=false;if(mounted.current&&current.current===actor)setBusy(false);}
 }
 function openPhotoPicker(input:HTMLInputElement|null){if(!input||busy||loading||!!error||!record)return;pickerDone.current?.();pickerDone.current=beginProfilePhotoPicker(userId,input);input.click();}
 async function save(){
  if(mutex.current||!record||loading||error)return;mutex.current=true;setBusy(true);setFailure('');setNotice('');const actor=userId;
  const nextDisplayName=showDisplayName?(name.trim()||null):(record.display_name||null);
  const valid=()=>mounted.current&&current.current===actor;
  try{
   await sameUser(actor);if(!valid())return;
   let path=removePhoto?null:record.photo_path;
   if(photo){
    path=uploaded.current||`${actor}/${crypto.randomUUID()}.jpg`;
    if(!uploaded.current){const result=await deadline(supabase.storage.from(BUCKET).upload(path,photo,{contentType:'image/jpeg',upsert:false}),20000);if(result.error)throw result.error;if(result.data?.path!==path)throw new Error('Photo upload was not confirmed.');uploaded.current=path;}
   }
   await sameUser(actor);if(!valid())return;
   const result=await deadline(supabase.rpc('matmove_save_account_presentation',{p_display_name:nextDisplayName,p_photo_path:path,p_expected:version}),20000);
   if(result.error)throw result.error;
   const saved=validatePresentation(result.data,actor);
   if(saved.version!==version+1||saved.photo_path!==path||saved.display_name!==nextDisplayName)throw new Error('Your profile save was not confirmed. Reload it before trying again.');
   if(!valid())return;
   dirty.current=false;uploaded.current='';setPhoto(null);setRemovePhoto(false);setName(saved.display_name||'');setVersion(saved.version);setNotice('Profile saved. Your verified identity details have not changed.');
   window.dispatchEvent(new CustomEvent(EVENT,{detail:{userId:actor}}));
  }catch(err:any){if(valid())setFailure(`${err.message||'Could not save your profile.'} Reload saved profile to check its latest state before retrying.`);}
  finally{mutex.current=false;if(valid())setBusy(false);}
 }
 return <section aria-labelledby="mm-profile-edit-title" className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 sm:p-6">
  {showPasskey&&<PasskeySecurity userId={userId}/>}
  <div className="flex flex-wrap items-center gap-4"><Photo size="large" url={removePhoto?'':preview||photoUrl} onImageError={()=>void reload()}/><div><h2 id="mm-profile-edit-title" className="text-lg font-bold text-slate-900">{showDisplayName?'Your profile photo & display name':'Your profile photograph'}</h2><p className="mt-1 max-w-lg text-sm text-slate-600">{showDisplayName?'Personalize your account here. Your legal name, phone, email and verified identity are managed separately through KYC.':'Take a fresh profile photo with your camera or choose an image from this device.'}</p></div></div>
  {loading?<p role="status" className="mt-4 flex items-center gap-2 text-sm text-slate-600"><Loader2 size={16} className="animate-spin"/>Loading profile…</p>:error?<p role="alert" className="mt-4 text-sm text-red-700">{error}</p>:null}
  {photoError&&!loading&&<p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{photoError}</p>}
  <div className="mt-4 space-y-4">
   {showDisplayName&&<label className="block text-sm font-bold text-slate-700">Display name (optional)<input type="text" autoComplete="nickname" value={name} maxLength={60} disabled={busy||loading||!!error||!record} onChange={e=>{setName(e.target.value);dirty.current=true;setNotice('');}} className="mt-2 w-full rounded-xl border p-3 text-base font-normal" placeholder="How you want your account to appear"/></label>}
   <input ref={cameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="user" disabled={busy||loading||!!error||!record} onChange={e=>{const file=e.target.files?.[0];e.target.value='';pickerDone.current?.();pickerDone.current=null;if(file)void choose(file);}} className="sr-only"/>
   <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||loading||!!error||!record} onChange={e=>{const file=e.target.files?.[0];e.target.value='';pickerDone.current?.();pickerDone.current=null;if(file)void choose(file);}} className="sr-only"/>
   <div className="flex flex-wrap gap-3">
    <button type="button" disabled={busy||loading||!!error||!record} onClick={()=>openPhotoPicker(cameraInput.current)} className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm disabled:opacity-50"><Camera size={18}/>{record?.photo_path||photo?'Retake profile photo':'Take profile photo'}</button>
    <button type="button" disabled={busy||loading||!!error||!record} onClick={()=>openPhotoPicker(fileInput.current)} className="flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-sm disabled:opacity-50"><UploadCloud size={18}/>Choose from device</button>
    {(record?.photo_path||photo)&&<button type="button" disabled={busy||loading||!!error} onClick={()=>{setPhoto(null);setRemovePhoto(true);dirty.current=true;uploaded.current='';setNotice('');}} className="min-h-11 rounded-xl px-4 text-sm font-bold text-red-700 hover:bg-red-50">Remove photo</button>}
   </div>
   <p className="text-xs text-slate-500">JPG, PNG or WebP up to 5 MB. Photos are resized and saved privately; removing a photo hides it from your profile.</p>
   <div className="flex flex-wrap gap-3"><button type="button" disabled={busy||loading||!!error||!record} onClick={()=>void save()} className="min-h-11 rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white disabled:opacity-50">{busy?'Saving profile…':'Save profile'}</button><button type="button" disabled={busy||loading} onClick={()=>{dirty.current=false;setPhoto(null);setRemovePhoto(false);uploaded.current='';setFailure('');setNotice('');void reload();}} className="flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold disabled:opacity-50"><RefreshCw size={16}/>Reload saved profile</button></div>
  </div>
  {failure&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{failure}</p>}{notice&&<p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
 </section>;
}
