import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {beginProfilePhotoPicker} from '@/lib/profilePhotoPicker';
import {catalogMoney,catalogCheckoutAllowed} from '@/lib/catalogMoney';
export {catalogMoney,catalogCheckoutAllowed} from '@/lib/catalogMoney';

const uidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const BUCKET='product_images';
type Draft={id:string;version:string|null;name:string;price:string;currency:'SLE'|'USD';description:string;phone:string;paths:string[];available:boolean;legacy:string};
type Save={p_id:string;p_expected:string|null;p_name:string;p_price:string;p_currency:'SLE'|'USD';p_description:string;p_whatsapp:string;p_image_paths:string[];p_available:boolean};
const fresh=():Draft=>({id:crypto.randomUUID(),version:null,name:'',price:'',currency:'SLE',description:'',phone:'232',paths:[],available:true,legacy:''});
function minor(value:unknown){const s=String(value??'');if(!/^\d{1,9}(\.\d{1,2})?$/.test(s))throw Error('Enter a positive price with up to two decimal places.');const[a,b='']=s.split('.'),n=BigInt(a)*100n+BigInt(b.padEnd(2,'0'));if(n<=0n||n>99999999999n)throw Error('Enter a valid product price.');return n;}

const ownPath=(path:unknown,userId:string):path is string=>typeof path==='string'&&uidPattern.test(userId)&&new RegExp(`^${userId}(/|-)[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.(jpg|jpeg|png|webp)$`).test(path);
const publicUrl=(path:string)=>supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
function safeUrl(value:unknown){try{const u=new URL(String(value));return u.protocol==='https:'?u.href:'';}catch{return '';}}
export function catalogPhotos(p:any):string[]{
 const paths=p?.image_paths;
 if(Array.isArray(paths)&&paths.length){if(paths.length<=3&&new Set(paths).size===paths.length&&paths.every(path=>ownPath(path,p.merchant_id)))return paths.map(publicUrl).map(safeUrl).filter(Boolean);}
 const legacy=safeUrl(p?.image_url);return legacy?[legacy]:[];
}
function legacyPath(p:any,userId:string){try{const marker='__matmove_image__',base=publicUrl(marker),u=new URL(p.image_url),b=new URL(base);const prefix=b.pathname.slice(0,-marker.length);if(u.origin!==b.origin||!u.pathname.startsWith(prefix))return null;const path=decodeURIComponent(u.pathname.slice(prefix.length));return ownPath(path,userId)?path:null;}catch{return null;}}
export function ProductGallery({product,onOpen,size='card'}:{product:any;onOpen?:()=>void;size?:'card'|'detail'}){
 const urls=catalogPhotos(product),[index,setIndex]=useState(0),touchStart=useRef<number|null>(null);useEffect(()=>setIndex(0),[product?.id,urls.join('|')]);
 const imageClass=size==='detail'?'h-[min(44dvh,420px)]':'h-44';
 const image=urls.length
  ? <img src={urls[index]||urls[0]} alt={`${product.name} — photo ${Math.min(index+1,urls.length)}`} loading="lazy" onError={event=>{event.currentTarget.onerror=null;event.currentTarget.src='/image-unavailable.svg';}} className="h-full w-full object-cover"/>
  : <p className="text-sm font-medium text-slate-500">No product photo available</p>;
 return <div className="overflow-hidden bg-slate-100 touch-pan-y"
  onTouchStart={event=>{touchStart.current=event.touches[0]?.clientX??null;}}
  onTouchEnd={event=>{const start=touchStart.current;touchStart.current=null;if(start===null||urls.length<2)return;const delta=(event.changedTouches[0]?.clientX??start)-start;if(Math.abs(delta)>42)setIndex(current=>Math.max(0,Math.min(urls.length-1,current+(delta<0?1:-1))));}}>
  {onOpen
   ? <button type="button" onClick={onOpen} aria-label={`View ${product.name} details and photos`} className={`flex w-full ${imageClass} items-center justify-center overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600`}>{image}</button>
   : <div className={`flex ${imageClass} items-center justify-center overflow-hidden`}>{image}</div>}
  {urls.length>1&&<><div className="flex items-center justify-between px-3 pt-2 text-[11px] font-semibold text-slate-500"><span>Swipe to view photos</span><span>{index+1} / {urls.length}</span></div><div className="flex gap-2 overflow-x-auto p-2" aria-label={`${product.name} photos`}>{urls.map((url,i)=><button type="button" key={url} aria-label={`Photo ${i+1} of ${product.name}`} aria-pressed={index===i} onClick={()=>setIndex(i)} className={`h-12 w-12 shrink-0 overflow-hidden rounded-xl border-2 ${index===i?'border-emerald-600':'border-white'}`}><img src={url} alt="" loading="lazy" decoding="async" onError={event=>{event.currentTarget.onerror=null;event.currentTarget.src='/image-unavailable.svg';}} className="h-full w-full object-cover"/></button>)}</div></>}
 </div>;
}
async function bounded<T>(work:PromiseLike<T>):Promise<T>{let timer=0;try{return await Promise.race([Promise.resolve(work),new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(Error('Request timed out. Check the saved product before retrying.')),20000);})]);}finally{window.clearTimeout(timer);}}
async function sameUser(id:string){const r=await bounded(supabase.auth.getSession());if(r.error||r.data.session?.user.id!==id||!r.data.session.access_token)throw Error('Your sign-in changed. Reopen Business.');return r.data.session;}
export function productUploadError(error:any){
 const code=String(error?.statusCode||error?.status||'');
 const message=String(error?.message||'').toLowerCase();
 if(code==='401'||message.includes('jwt'))return 'Your photo upload session expired. Sign in again before uploading.';
 if(code==='403'||message.includes('row-level')||message.includes('unauthorized'))return 'Photo storage denied this upload. Ask Admin to check the product photo storage setup. Your product changes are still here.';
 if(code==='404'||message.includes('bucket not found'))return 'The product photo bucket is unavailable. Ask Admin to install the product photo storage setup.';
 if(code==='413'||message.includes('size'))return 'The photo exceeds the storage limit. Choose a photo up to 5 MB.';
 if(code==='415'||message.includes('mime')||message.includes('content type'))return 'Photo storage rejected this format. Choose a JPG, PNG or WebP photo.';
 return 'Photo upload was not confirmed'+(/^\d{3}$/.test(code)?` (storage ${code})`:'')+'. Your changes are retained; check your connection and retry.';
}
export async function prepareProductPhoto(file:File):Promise<Blob>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size===0||file.size>5242880)throw Error('Choose a JPG, PNG or WebP image up to 5 MB.');
 const url=URL.createObjectURL(file),image=new Image();try{
  await bounded(new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('This image could not be opened.'));image.src=url;}));
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40000000)throw Error('This image is too large to process. Choose a smaller photo.');
  const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));const ctx=canvas.getContext('2d');if(!ctx)throw Error('Photo processing is unavailable.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await bounded(new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Photo processing failed.')),'image/jpeg',0.86)));if(blob.type!=='image/jpeg'||blob.size<=0||blob.size>5242880)throw Error('The processed photo is too large. Choose a smaller photo.');return blob;
 }finally{image.onload=null;image.onerror=null;URL.revokeObjectURL(url);}
}
function validateSave(v:any,id:string):Save{
 const keys=['p_id','p_expected','p_name','p_price','p_currency','p_description','p_whatsapp','p_image_paths','p_available'];
 if(!v||Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k))||!uidPattern.test(v.p_id)||!(v.p_expected===null||typeof v.p_expected==='string'&&/^\d{1,18}$/.test(v.p_expected))||typeof v.p_name!=='string'||!v.p_name.trim()||v.p_name.length>120||typeof v.p_description!=='string'||v.p_description.length>2000||!['SLE','USD'].includes(v.p_currency)||typeof v.p_whatsapp!=='string'||!/^\+[1-9]\d{6,14}$/.test(v.p_whatsapp)||!Array.isArray(v.p_image_paths)||v.p_image_paths.length>3||new Set(v.p_image_paths).size!==v.p_image_paths.length||!v.p_image_paths.every((p:unknown)=>ownPath(p,id))||typeof v.p_available!=='boolean')throw Error('The saved product request is invalid. Reopen Business; do not submit another copy.');minor(v.p_price);return v;
}
function matches(p:any,b:Save,userId:string){return p?.id===b.p_id&&p.merchant_id===userId&&p.name===b.p_name&&String(p.currency)===b.p_currency&&minor(p.price)===minor(b.p_price)&&String(p.description??'')===b.p_description&&p.whatsapp_number===b.p_whatsapp&&JSON.stringify(p.image_paths)===JSON.stringify(b.p_image_paths)&&p.is_available===b.p_available;}
function version(p:any){const v=String(p?.catalog_version??'');if(!/^\d{1,18}$/.test(v))throw Error('Product version could not be verified. Refresh your catalog.');return v;}
export function MerchantProductCatalog({userId,products,loading,loadError,onReload}:{userId:string;products:any[];loading:boolean;loadError:string;onReload:()=>Promise<void>}){
 const [draft,setDraft]=useState<Draft>(fresh),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retained,setRetained]=useState<Save|null>(null),[storageError,setStorageError]=useState(false),[deleteId,setDeleteId]=useState('');
 const formRef=useRef<HTMLFieldSetElement|null>(null);
 const mounted=useRef(false),current=useRef(userId),lock=useRef(false),epoch=useRef(0);current.current=userId;const key=`matmove:catalog-save:${userId}`;
 useEffect(()=>{mounted.current=true;epoch.current++;setDraft(fresh());setRetained(null);setStorageError(false);setError('');setNotice('');setBusy(false);setDeleteId('');lock.current=false;
  try{const raw=localStorage.getItem(key);if(raw){const body=validateSave(JSON.parse(raw),userId);setRetained(body);setError('A product save needs confirmation. Retry the original request before making more changes.');}}
  catch{setStorageError(true);setError('The saved product request could not be read. Reopen Business when browser storage is available.');}
  return()=>{mounted.current=false;epoch.current++;};
 },[userId,key]);
 const live=(n:number)=>mounted.current&&current.current===userId&&epoch.current===n;
 const change=(patch:Partial<Draft>)=>{if(lock.current||retained||storageError)return;setDraft(d=>({...d,...patch}));setError('');setNotice('');};
 const rowsValid=products.every(p=>p?.merchant_id===userId&&uidPattern.test(p.id));
 async function upload(event:React.ChangeEvent<HTMLInputElement>){const input=event.target,files=Array.from(input.files||[]);input.value='';if(!files.length||lock.current||retained||storageError)return;
  if(files.length+draft.paths.length>3){setError('Each product can have up to three photos. Remove a photo first.');return;}lock.current=true;setBusy(true);setError('');const n=epoch.current;
  try{await sameUser(userId);for(const file of files){if(!live(n))return;const blob=await prepareProductPhoto(file);await sameUser(userId);if(!live(n))return;const path=`${userId}/${crypto.randomUUID()}.jpg`,r=await bounded(supabase.storage.from(BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:false}));if(r.error)throw Error(productUploadError(r.error));if(r.data?.path!==path)throw Error(productUploadError(null));await sameUser(userId);if(!live(n))return;setDraft(d=>({...d,paths:[...d.paths,path],legacy:''}));}
   await sameUser(userId);
  }catch(e:any){if(live(n))setError(e.message||'Photo upload failed.');}finally{if(live(n)){lock.current=false;setBusy(false);}}
 }
 function edit(p:any){if(lock.current||retained||storageError)return;try{if(p.merchant_id!==userId)throw Error('This product does not belong to your account.');const paths=Array.isArray(p.image_paths)?[...p.image_paths]:[];let legacy='';if(!paths.length&&p.image_url){const path=legacyPath(p,userId);if(path)paths.push(path);else legacy=safeUrl(p.image_url)||'unverified';}const currency=p.currency??'SLE';if(!['SLE','USD'].includes(currency))throw Error('Product currency could not be verified.');setDraft({id:p.id,version:version(p),name:p.name,price:String(p.price),currency,description:p.description||'',phone:String(p.whatsapp_number||'232').replace(/\D/g,''),paths,available:p.is_available!==false,legacy});setError('');setNotice('Editing this product. Save to publish your changes.');formRef.current?.scrollIntoView({behavior:'smooth',block:'start'});}catch(e:any){setError(e.message);}}
 async function save(retry=false){if(lock.current||storageError||loading||loadError)return;lock.current=true;setBusy(true);setError('');setNotice('');const n=epoch.current;let body:Save|undefined;
  try{
   const session=await sameUser(userId);if(!live(n))return;
   if(retry){if(!retained)throw Error('No saved request is available.');body=validateSave(retained,userId);}
   else{if(retained)throw Error('Confirm the original save first.');if(draft.version===null&&draft.paths.length<2)throw Error('Upload at least two product photos before adding this product.');if(draft.legacy)throw Error('Replace or explicitly remove the older photo before saving this edit.');const cents=minor(draft.price);body=validateSave({p_id:draft.id,p_expected:draft.version,p_name:draft.name.trim(),p_price:`${cents/100n}.${String(cents%100n).padStart(2,'0')}`,p_currency:draft.currency,p_description:draft.description.trim(),p_whatsapp:`+${draft.phone}`,p_image_paths:draft.paths,p_available:draft.available},userId);localStorage.setItem(key,JSON.stringify(body));setRetained(body);}
   let confirmed:any=null;
   if(retry){const previous=await bounded(supabase.from('products').select('*').eq('id',body.p_id).maybeSingle());if(previous.error)throw Error('The original save could not be checked. Retry the same request.');await sameUser(userId);if(!live(n))return;
    if(previous.data&&matches(previous.data,body,userId)&&(body.p_expected===null||BigInt(version(previous.data))===BigInt(body.p_expected)+1n))confirmed=previous.data;
   }
   if(!confirmed){if(!live(n))return;const r=await bounded(supabase.rpc('matmove_catalog_save',body).setHeader('Authorization',`Bearer ${session.access_token}`));if(r.error){if(r.error.code==='P0001'){localStorage.removeItem(key);if(live(n))setRetained(null);}throw Error(r.error.code==='P0001'?String(r.error.message).replace(/^[A-Z]+: /,''):'Save was not confirmed. Retry the original request.');}confirmed=r.data;}
   await sameUser(userId);if(!live(n))return;if(!matches(confirmed,body,userId)||(body.p_expected!==null&&BigInt(version(confirmed))!==BigInt(body.p_expected)+1n))throw Error('The save receipt did not match your changes. Retry the original request.');version(confirmed);
   localStorage.removeItem(key);setRetained(null);setDraft(fresh());setNotice('Product saved.');await onReload();
  }catch(e:any){if(live(n))setError(e.message||'Product save was not confirmed.');}finally{if(live(n)){lock.current=false;setBusy(false);}}
 }
 async function remove(){if(!deleteId||lock.current||retained||storageError)return;const id=deleteId,n=epoch.current;lock.current=true;setBusy(true);setError('');try{await sameUser(userId);if(!live(n))return;const r=await bounded(supabase.rpc('matmove_merchant_delete_product',{p_product_id:id}));if(r.error)throw Error(r.error.message||'This listing could not be deleted.');if(r.data?.deleted!==true||r.data.productId!==id)throw Error('Listing deletion was not confirmed. Reload your catalogue before retrying.');await sameUser(userId);if(!live(n))return;setDeleteId('');if(draft.id===id)setDraft(fresh());setNotice('Listing removed from your public catalogue. Existing orders and payment records were retained.');await onReload();}catch(e:any){if(live(n))setError(e.message);}finally{if(live(n)){lock.current=false;setBusy(false);}}}
 return <section aria-label="Merchant product catalog" className="space-y-4">
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
  {retained&&<div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><p className="font-bold">Unconfirmed product save: {retained.p_name}</p><p className="text-sm">{catalogMoney(retained.p_price,retained.p_currency)} · {retained.p_available?'Available':'Sold'}</p><button type="button" disabled={busy||loading} onClick={()=>void save(true)} className="mt-2 min-h-11 rounded-lg border px-3 font-bold">Retry original product save</button></div>}
  <fieldset ref={formRef} disabled={busy||!!retained||storageError||loading||!!loadError} className="space-y-3 rounded-2xl border bg-white p-4"><legend className="px-2 font-bold">{draft.version===null?'Add new product':'Edit product'}</legend>
   <label className="block text-sm font-bold">Product name<input aria-label="Product name" maxLength={120} value={draft.name} onChange={e=>change({name:e.target.value})} className="mt-1 w-full rounded-xl border p-3"/></label>
   <div className="grid grid-cols-2 gap-3"><label className="text-sm font-bold">Price<input aria-label="Product price" inputMode="decimal" value={draft.price} onChange={e=>change({price:e.target.value})} placeholder="1000.00" className="mt-1 w-full rounded-xl border p-3"/></label><label className="text-sm font-bold">Currency<select aria-label="Product currency" value={draft.currency} onChange={e=>change({currency:e.target.value as 'SLE'|'USD'})} className="mt-1 w-full rounded-xl border p-3"><option>SLE</option><option>USD</option></select></label></div>
   {draft.currency==='USD'&&<p className="text-sm text-amber-900">USD listing only. Wallet checkout is unavailable; buyers can contact you. No currency conversion is applied.</p>}
   <label className="block text-sm font-bold">Description<textarea aria-label="Product description" maxLength={2000} value={draft.description} onChange={e=>change({description:e.target.value})} className="mt-1 w-full rounded-xl border p-3"/></label>
   <label className="block text-sm font-bold">WhatsApp number with country code<input aria-label="Product WhatsApp" inputMode="tel" value={draft.phone} onChange={e=>change({phone:e.target.value.replace(/\D/g,'')})} className="mt-1 w-full rounded-xl border p-3"/></label>
   <label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input aria-label="Product available" type="checkbox" checked={draft.available} onChange={e=>change({available:e.target.checked})}/>Available for sale (uncheck to mark Sold)</label>
   <section className="space-y-3 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/50 p-3">
    <div className="flex items-center justify-between gap-2"><div><p className="text-sm font-extrabold text-slate-900">Product images</p><p className="mt-0.5 text-xs text-slate-600">Add at least 2 clear photos so customers can see your product from different angles.</p></div><span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-emerald-800">{draft.paths.length}/3</span></div>
    <label htmlFor="matmove-product-photo-upload" className={`flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-5 text-center shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 ${busy||!!retained||draft.paths.length>=3?'pointer-events-none opacity-50':''}`}>
     <span className="grid h-10 w-10 place-items-center rounded-full bg-emerald-100 text-emerald-800"><svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15.5v3A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-3"/></svg></span>
     <span className="text-sm font-extrabold text-emerald-900">Tap to upload product images</span><span className="text-xs text-slate-500">JPG, PNG or WebP · Up to 5 MB each · Maximum 3 photos</span>
     <input id="matmove-product-photo-upload" aria-label="Product photos" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy||!!retained||draft.paths.length>=3} onClick={e=>beginProfilePhotoPicker(userId,e.currentTarget)} onChange={e=>void upload(e)} className="sr-only"/>
    </label>
    <div className="flex flex-wrap gap-3">{draft.paths.map((path,i)=><div key={path} className="rounded-xl bg-white p-2 shadow-sm"><img src={publicUrl(path)} alt={`Product draft ${i+1}`} className="h-20 w-20 rounded-lg object-cover"/><button type="button" onClick={()=>change({paths:draft.paths.filter(p=>p!==path)})} className="mt-1 min-h-9 text-xs font-bold text-rose-700 underline">Remove photo {i+1}</button></div>)}</div>
   </section>
   {draft.legacy&&<div className="rounded-xl bg-amber-50 p-3"><p className="text-sm">This older photo cannot be verified for editing. Replace it or remove it explicitly before saving.</p>{safeUrl(draft.legacy)&&<img src={draft.legacy} alt="Older product photo" className="mt-2 h-20 w-20 object-cover"/>}<button type="button" onClick={()=>change({legacy:''})} className="min-h-11 text-sm font-bold underline">Remove older photo</button></div>}
   <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void save()} className="min-h-11 rounded-xl bg-orange-600 px-4 font-bold text-white">{busy?'Working…':draft.version===null?'Add to Catalog':'Save product changes'}</button>{draft.version!==null&&<button type="button" onClick={()=>{if(!lock.current){setDraft(fresh());setError('');}}} className="min-h-11 rounded-xl border px-4 font-bold">Cancel edit</button>}</div>
  </fieldset>
  {loading?<p role="status" className="py-4 text-sm">Loading your catalog…</p>:loadError||!rowsValid?<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm">{loadError||'Your catalog could not be verified.'}<button type="button" disabled={busy} onClick={()=>void onReload()} className="ml-2 min-h-11 font-bold underline">Retry catalog</button></p>:!products.length?<p className="py-4 text-sm text-slate-600">No products listed yet.</p>:<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{products.map(p=><article key={p.id} className="overflow-hidden rounded-2xl border bg-white"><ProductGallery product={p}/><div className="space-y-2 p-4"><h3 className="font-bold">{p.name}</h3><p className="font-bold text-orange-700">{catalogMoney(p.price,p.currency??'SLE')}</p><p className={`text-sm font-bold ${p.is_available===false?'text-red-700':'text-emerald-800'}`}>{p.is_available===false?'Sold':'Available'}</p><p className="text-sm text-slate-600">{p.description}</p><div className="flex flex-wrap gap-2"><button type="button" disabled={busy||!!retained||storageError} onClick={()=>edit(p)} className="min-h-11 rounded-lg border px-3 font-bold">Edit {p.name}</button><button type="button" disabled={busy||!!retained||storageError} onClick={()=>setDeleteId(p.id)} className="min-h-11 px-2 text-sm text-red-700">Delete listing</button></div></div></article>)}</div>}
  {deleteId&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4"><p>Delete this listing? Existing order records remain separate. You can mark it Sold instead.</p><button type="button" disabled={busy} onClick={()=>void remove()} className="mr-3 min-h-11 font-bold text-red-800">Confirm delete listing</button><button type="button" disabled={busy} onClick={()=>setDeleteId('')} className="min-h-11 font-bold">Keep listing</button></div>}
 </section>;
}
