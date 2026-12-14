import {useCallback,useEffect,useRef,useState} from 'react';
import {AlertTriangle,ArrowLeft,ArrowRight,Check,ChevronRight,Clock,MapPin,MessageCircle,Phone,RefreshCw,Send,ShieldAlert,ShieldCheck} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import './SafetyEmergency.css';

type Role='rider'|'driver'|'merchant';
type Category='personal_safety'|'medical'|'accident'|'harassment'|'other';
type Status='new'|'acknowledged'|'in_progress'|'resolved';
type Incident={id:string;incident_number:string;category:Category;description:string;booking_id:string|null;priority:'high'|'critical';status:Status;created_at:string;updated_at:string;unread_count:number;last_message:string};
type Message={id:string;sender_type:'customer'|'admin';body:string;created_at:string;read_at:string|null};
type ActiveBooking={id:string;status:string;pickup_location:string|null;destination_location:string|null};
const categories:{value:Category;label:string}[]=[
 {value:'personal_safety',label:'Personal safety'},
 {value:'medical',label:'Medical assistance'},
 {value:'accident',label:'Road accident'},
 {value:'harassment',label:'Harassment or threat'},
 {value:'other',label:'Other urgent issue'}
];
const uuid=()=>crypto.randomUUID();
const normalizePhone=(value:unknown)=>String(value||'').replace(/[^0-9]/g,'');
const validUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const pretty=(value:string)=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString():'Time unavailable';};
const statusLabel=(status:Status)=>({new:'New',acknowledged:'Acknowledged',in_progress:'In progress',resolved:'Resolved'}[status]||status);
const categoryLabel=(category:Category)=>categories.find(c=>c.value===category)?.label||'Safety issue';

export default function SafetyEmergency({userId,role,onBack}:{userId:string;role:Role;onBack:()=>void}){
 const [phone,setPhone]=useState('');
 const [incidents,setIncidents]=useState<Incident[]>([]);
 const [selected,setSelected]=useState<string|null>(null);
 const [messages,setMessages]=useState<Message[]>([]);
 const [activeBooking,setActiveBooking]=useState<ActiveBooking|null>(null);
 const [category,setCategory]=useState<Category>('personal_safety');
 const [description,setDescription]=useState('');
 const [location,setLocation]=useState<{latitude:number;longitude:number}|null>(null);
 const [locationState,setLocationState]=useState<'idle'|'loading'|'ready'|'error'>('idle');
 const [showForm,setShowForm]=useState(false);
 const [reply,setReply]=useState('');
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const requestKey=useRef<string|null>(null);
 const current=useRef(userId);current.current=userId;
 const selectedRef=useRef<string|null>(selected);selectedRef.current=selected;


 useEffect(()=>{
  let live=true;
  void supabase.from('matmove_public_contacts').select('whatsapp_phone')
   .eq('kind','whatsapp').eq('is_active',true).order('display_order',{ascending:true})
   .limit(1).maybeSingle().then(({data,error})=>{
    if(live&&!error)setPhone(normalizePhone(data?.whatsapp_phone));
   });
  return()=>{live=false;};
 },[]);

 const loadIncidents=useCallback(async()=>{
  const actor=userId;
  const {data,error}=await supabase.rpc('matmove_emergency_customer_list');
  if(error)throw error;
  if(current.current!==actor)return;
  if(data?.user_id!==actor||!Array.isArray(data.items))throw new Error('Safety records could not be verified.');
  const valid=data.items.filter((item:any)=>validUuid(item.id)&&typeof item.incident_number==='string'&&['new','acknowledged','in_progress','resolved'].includes(item.status));
  setIncidents(valid as Incident[]);
 },[userId]);

 const loadMessages=useCallback(async(id:string)=>{
  const actor=userId;
  const {data,error}=await supabase.rpc('matmove_emergency_customer_messages',{p_incident_id:id});
  if(error)throw error;
  if(current.current!==actor||selectedRef.current!==id)return;
  if(data?.user_id!==actor||data?.incident?.id!==id||!Array.isArray(data.messages))throw new Error('Emergency conversation could not be verified.');
  setMessages(data.messages as Message[]);
 },[userId]);

 useEffect(()=>{
  let live=true;
  const load=async()=>{
   setLoading(true);setError('');
   try{
    if(role==='rider'||role==='driver'){
     const {data,error}=await supabase.from('bookings').select('id,status,pickup_location,destination_location')
       .eq(role==='driver'?'driver_id':'rider_id',userId).order('created_at',{ascending:false}).limit(10);
     if(error)throw error;
     const active=(Array.isArray(data)?data:[]).find((b:any)=>!['completed','cancelled','rejected'].includes(String(b.status||'').toLowerCase()));
     if(live&&active&&validUuid(active.id))setActiveBooking(active as ActiveBooking);
    }
    await loadIncidents();
   }catch(e){if(live)setError(e instanceof Error?e.message:'Safety services are temporarily unavailable.');}
   finally{if(live)setLoading(false);}
  };
  void load();
  const channel=supabase.channel('matmove-emergency-customer-'+userId)
   .on('postgres_changes',{event:'*',schema:'public',table:'matmove_emergency_incidents',filter:'customer_id=eq.'+userId},()=>{if(live)void loadIncidents().catch(()=>{});})
   .on('postgres_changes',{event:'*',schema:'public',table:'matmove_emergency_messages'},()=>{const id=selectedRef.current;if(live&&id)void loadMessages(id).catch(()=>{});})
   .subscribe();
  return()=>{live=false;void supabase.removeChannel(channel);};
 },[userId,role,loadIncidents,loadMessages]);

 const shareLocation=()=>{
  if(!navigator.geolocation){setLocationState('error');setError('Location sharing is not available in this browser.');return;}
  setLocationState('loading');
  navigator.geolocation.getCurrentPosition(
   position=>{setLocation({latitude:position.coords.latitude,longitude:position.coords.longitude});setLocationState('ready');setError('');},
   ()=>{setLocationState('error');setError('MatMove could not access your location. You can still send the incident without it.');},
   {enableHighAccuracy:true,timeout:12000,maximumAge:15000}
  );
 };

 const submitIncident=async(e:React.FormEvent)=>{
  e.preventDefault();if(busy||description.trim().length<5)return;
  setBusy(true);setError('');setNotice('');
  const key=requestKey.current||uuid();requestKey.current=key;
  try{
   const {data,error}=await supabase.rpc('matmove_emergency_customer_open',{
    p_request_key:key,p_customer_role:role,p_category:category,p_description:description.trim(),
    p_booking_id:activeBooking?.id||null,p_latitude:location?.latitude??null,p_longitude:location?.longitude??null
   });
   if(error)throw error;
   if(data?.user_id!==userId||!validUuid(data?.incident?.id)||typeof data?.incident?.incident_number!=='string')throw new Error('MatMove did not confirm the emergency report. Retry the same report.');
   const id=data.incident.id;
   requestKey.current=null;setDescription('');setLocation(null);setLocationState('idle');setShowForm(false);setSelected(id);selectedRef.current=id;setNotice('Your safety report has been sent to MatMove. Keep this screen open for replies.');await Promise.all([loadMessages(id),loadIncidents()]);
  }catch(e){setError(e instanceof Error?e.message:'The safety report could not be sent. You can retry.');}
  finally{setBusy(false);}
 };

 const sendReply=async(e:React.FormEvent)=>{
  e.preventDefault();if(!selected||!reply.trim()||busy)return;
  setBusy(true);setError('');
  try{
   const {data,error}=await supabase.rpc('matmove_emergency_customer_message',{p_incident_id:selected,p_request_key:uuid(),p_body:reply.trim()});
   if(error)throw error;
   if(data?.incident_id!==selected||!validUuid(data.id))throw new Error('Message delivery was not confirmed.');
   setReply('');await Promise.all([loadMessages(selected),loadIncidents()]);
  }catch(e){setError(e instanceof Error?e.message:'The message could not be sent.');}
  finally{setBusy(false);}
 };

 const openIncident=async(id:string)=>{
  setSelected(id);selectedRef.current=id;setShowForm(false);setMessages([]);setError('');
  try{await loadMessages(id);}catch(e){setError(e instanceof Error?e.message:'Conversation could not be loaded.');}
 };

 return <section className="mm-emergency-page mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
  <header className="mb-4 flex items-center gap-3">
   <button type="button" onClick={onBack} aria-label="Back to Account" className="mm-emergency-icon-button"><ArrowLeft size={19}/></button>
   <div className="min-w-0 flex-1"><p className="text-xs font-black uppercase tracking-wider text-rose-700">MatMove safety</p><h1 className="text-2xl font-black">Safety & Emergency</h1></div>
   <ShieldAlert className="text-rose-600" size={27}/>
  </header>
  <div className="mm-emergency-notice" role="note"><AlertTriangle size={18}/><p>MatMove support is not a police, ambulance or emergency-response service. If you are in immediate danger or need urgent public emergency assistance, contact the appropriate local emergency service directly.</p></div>
  <div className="mm-emergency-actions">
   {phone
    ? <a href={'tel:+'+phone} className="mm-emergency-call"><Phone size={20}/><span><b>Call MatMove Support</b><small>+{phone} · Opens your phone dialler</small></span><ChevronRight size={19}/></a>
    : <div className="mm-emergency-call is-disabled"><Phone size={20}/><span><b>Call MatMove Support</b><small>Support phone is not currently published</small></span></div>}
   {phone
    ? <a href={'https://wa.me/'+phone} target="_blank" rel="noopener noreferrer" className="mm-emergency-whatsapp"><MessageCircle size={20}/><span><b>WhatsApp MatMove Support</b><small>Open the configured support contact</small></span><ChevronRight size={19}/></a>
    : <div className="mm-emergency-whatsapp is-disabled"><MessageCircle size={20}/><span><b>WhatsApp Support</b><small>Support contact is not currently published</small></span></div>}
   <button type="button" className="mm-emergency-report" onClick={()=>{setSelected(null);setMessages([]);setShowForm(true);setError('');setNotice('');}}><ShieldAlert size={20}/><span><b>Report a safety issue</b><small>Create an urgent incident for MatMove Support</small></span><ChevronRight size={19}/></button>
  </div>
  {notice&&<p role="status" className="mm-emergency-success"><Check size={17}/>{notice}</p>}
  {error&&<p role="alert" className="mm-emergency-error">{error}</p>}
  {showForm&&<form onSubmit={submitIncident} className="mm-emergency-form">
   <h2>What is happening?</h2>
   <p>Tell MatMove what kind of help you need. A ride, when available, will be attached to this report.</p>
   {activeBooking&&<div className="mm-emergency-booking"><b>Current ride attached</b><span>{activeBooking.pickup_location||'Pickup'} → {activeBooking.destination_location||'Destination'}</span><small>Ride status: {activeBooking.status}</small></div>}
   <label>Issue type<select value={category} onChange={e=>setCategory(e.target.value as Category)}>{categories.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
   <label>Describe what happened<textarea value={description} onChange={e=>setDescription(e.target.value)} rows={4} maxLength={2000} placeholder="Briefly describe what is happening and what help you need." required/></label>
   <div className="mm-emergency-location"><div><b>Share your current location (optional)</b><small>{locationState==='ready'?'Location attached to report':locationState==='loading'?'Getting location…':'Location is not shared unless you choose this'}</small></div><button type="button" onClick={shareLocation} disabled={locationState==='loading'}><MapPin size={16}/>{locationState==='ready'?'Update location':'Share location'}</button></div>
   <div className="mm-emergency-form-actions"><button type="button" onClick={()=>setShowForm(false)} disabled={busy}>Cancel</button><button type="submit" disabled={busy||description.trim().length<5}>{busy?'Sending report…':'Send safety report'}</button></div>
  </form>}
  {selected&&<section className="mm-emergency-chat">
   <div className="mm-emergency-chat-heading"><div><h2>Emergency chat</h2><p>Incident #{incidents.find(i=>i.id===selected)?.incident_number||'—'} · {statusLabel(incidents.find(i=>i.id===selected)?.status||'new')}</p></div><button type="button" onClick={()=>{setSelected(null);setMessages([]);}} aria-label="Close emergency chat">×</button></div>
   <div className="mm-emergency-messages">{messages.map(m=><article key={m.id} data-sender={m.sender_type}><b>{m.sender_type==='admin'?'MatMove Support':'You'}</b><p>{m.body}</p><small>{pretty(m.created_at)}</small></article>)}</div>
   <form onSubmit={sendReply} className="mm-emergency-reply"><input value={reply} onChange={e=>setReply(e.target.value)} maxLength={2000} placeholder="Write a message to MatMove Support"/><button type="submit" disabled={busy||!reply.trim()} aria-label="Send emergency message"><Send size={18}/></button></form>
  </section>}
  <section className="mm-emergency-history">
   <div className="mm-emergency-history-title"><div><h2>Your safety reports</h2><p>Updates and conversations from MatMove Support</p></div><button type="button" onClick={()=>void loadIncidents()} aria-label="Refresh safety reports"><RefreshCw size={17}/></button></div>
   {loading&&<p role="status" className="text-sm text-slate-500">Loading safety reports…</p>}
   {!loading&&incidents.length===0&&<p className="mm-emergency-empty">No safety reports yet.</p>}
   {incidents.map(i=><button key={i.id} type="button" className="mm-emergency-incident" onClick={()=>void openIncident(i.id)}>
    <span className="mm-emergency-incident-icon"><ShieldCheck size={19}/></span><span className="min-w-0 flex-1"><b>#{i.incident_number} · {categoryLabel(i.category)}</b><small>{statusLabel(i.status)} · {pretty(i.created_at)}</small><small className="truncate">{i.last_message}</small></span>{i.unread_count>0&&<span className="mm-emergency-unread">{i.unread_count}</span>}<ChevronRight size={17}/>
   </button>)}
  </section>
  <p className="mm-emergency-footer"><Clock size={14}/> Keep your phone accessible. MatMove Support replies are shown here when available.</p>
 </section>;
}
