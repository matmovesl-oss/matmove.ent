import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowLeft, Clock3, MapPin, MessageCircle, Phone, Plus, RefreshCw, Send, ShieldAlert, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type SafetyConversation = {
  id:string; ticket_number:string; subject:string; category:string; status:string;
  created_at:string; last_message_at:string; last_message:string; unread_count:number;
};
type SafetyMessage = { id:string; sender_type:'customer'|'admin'; body:string; created_at:string; read_at:string|null };
type SafetyEmergencyProps = { userId:string; role:string };

const statusLabel = (value:string) => value.replaceAll('_',' ');
const prettyTime = (value:string) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Time unavailable';
};
const normalizePhone = (value:unknown) => String(value||'').replace(/[^0-9]/g,'');

export default function SafetyEmergency({userId,role}:SafetyEmergencyProps) {
  const [phone,setPhone] = useState('');
  const [items,setItems] = useState<SafetyConversation[]>([]);
  const [selected,setSelected] = useState<string|null>(null);
  const [messages,setMessages] = useState<SafetyMessage[]>([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [compose,setCompose] = useState(false);
  const [issue,setIssue] = useState('Personal safety concern');
  const [body,setBody] = useState('');
  const [reply,setReply] = useState('');
  const [location,setLocation] = useState('');
  const [locationBusy,setLocationBusy] = useState(false);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const {data,error}=await supabase.rpc('matmove_support_customer_list');
      if(error)throw error;
      if(data?.user_id!==userId||!Array.isArray(data?.items))throw new Error('Your safety inbox could not be verified.');
      setItems(data.items.filter((item:SafetyConversation)=>item.category==='safety'));
    } catch(e) {
      setError(e instanceof Error?e.message:'Safety conversations are temporarily unavailable.');
    } finally { setLoading(false); }
  },[userId]);

  const loadMessages = useCallback(async (id:string) => {
    const {data,error}=await supabase.rpc('matmove_support_customer_messages',{p_conversation_id:id});
    if(error)throw error;
    if(data?.conversation?.id!==id||!Array.isArray(data.messages))throw new Error('This safety conversation could not be verified.');
    setMessages(data.messages as SafetyMessage[]);
  },[]);

  useEffect(()=>{
    let live=true;
    void (async()=>{
      const {data,error}=await supabase.from('matmove_public_contacts')
        .select('whatsapp_phone').eq('kind','whatsapp').eq('is_active',true)
        .order('display_order',{ascending:true}).limit(1).maybeSingle();
      if(live&&!error)setPhone(normalizePhone(data?.whatsapp_phone));
    })();
    return ()=>{live=false;};
  },[]);

  useEffect(()=>{
    void loadConversations();
    const channel=supabase.channel('customer-safety-'+userId)
      .on('postgres_changes',{event:'*',schema:'public',table:'matmove_support_conversations'},()=>{void loadConversations();})
      .on('postgres_changes',{event:'*',schema:'public',table:'matmove_support_messages'},()=>{if(selected)void loadMessages(selected).catch(()=>{});})
      .subscribe();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible'){void loadConversations();if(selected)void loadMessages(selected).catch(()=>{});}},15000);
    return ()=>{window.clearInterval(timer);void supabase.removeChannel(channel);};
  },[userId,selected,loadConversations,loadMessages]);

  async function openConversation(id:string) {
    setSelected(id);setCompose(false);setError('');setNotice('');setMessages([]);
    try { await loadMessages(id); }
    catch(e) { setError(e instanceof Error?e.message:'Conversation could not be loaded.'); }
  }

  async function requestLocation() {
    if(!navigator.geolocation) { setError('Location sharing is not available in this browser. You can still describe your location in your message.'); return; }
    setLocationBusy(true);setError('');
    navigator.geolocation.getCurrentPosition(
      position=>{setLocation(position.coords.latitude.toFixed(5)+', '+position.coords.longitude.toFixed(5));setLocationBusy(false);setNotice('Location attached. It will only be shared when you send your safety request.');},
      ()=>{setLocationBusy(false);setError('Location permission was not granted. You can still send your message without location.');},
      {enableHighAccuracy:true,timeout:12000,maximumAge:15000}
    );
  }

  async function submitIncident(event:FormEvent) {
    event.preventDefault();
    if(!body.trim()||busy)return;
    setBusy(true);setError('');setNotice('');
    const requestKey=crypto.randomUUID();
    const details=['Issue: '+issue,body.trim(),location?'Location shared by customer: '+location:null].filter(Boolean).join('\n\n');
    try {
      const {data,error}=await supabase.rpc('matmove_support_customer_open',{
        p_request_key:requestKey,p_subject:('Safety: '+issue).slice(0,100),p_category:'safety',p_body:details.slice(0,2000)
      });
      if(error)throw error;
      const id=data?.conversation?.id;
      if(typeof id!=='string'||data?.conversation?.category!=='safety')throw new Error('MatMove did not confirm your safety request.');
      setBody('');setLocation('');setCompose(false);setNotice('Your safety request has been sent to MatMove Support.');
      await loadConversations();await openConversation(id);
    } catch(e) {
      setError(e instanceof Error?e.message:'Your safety request could not be sent. Please try again or call MatMove.');
    } finally { setBusy(false); }
  }

  async function sendReply(event:FormEvent) {
    event.preventDefault();
    if(!selected||!reply.trim()||busy)return;
    setBusy(true);setError('');setNotice('');
    try {
      const {data,error}=await supabase.rpc('matmove_support_customer_message',{
        p_conversation_id:selected,p_request_key:crypto.randomUUID(),p_body:reply.trim()
      });
      if(error)throw error;
      if(data?.conversation_id!==selected||typeof data?.id!=='string')throw new Error('MatMove did not confirm delivery of your message.');
      setReply('');await loadMessages(selected);await loadConversations();setNotice('Message sent.');
    } catch(e) { setError(e instanceof Error?e.message:'Your message could not be sent.'); }
    finally { setBusy(false); }
  }

  const active=items.find(item=>item.id===selected);
  const wa=phone?'https://wa.me/'+phone:'';
  const tel=phone?'tel:+'+phone:'';

  return <section className="mx-auto w-full max-w-4xl space-y-4 px-3 py-4 sm:px-6 sm:py-6" aria-labelledby="mm-safety-title">
    <div className="flex items-center gap-3">
      <button type="button" onClick={()=>{setSelected(null);setCompose(false);setMessages([]);setError('');}} aria-label="Back to Account" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-slate-700 shadow-sm"><ArrowLeft size={19}/></button>
      <div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[.16em] text-rose-700">MatMove assistance</p><h1 id="mm-safety-title" className="text-2xl font-black text-slate-900">Safety & Emergency</h1><p className="text-xs text-slate-500">Urgent help and safety reports for your {role} account.</p></div>
    </div>
    <div className="rounded-2xl bg-rose-50 p-4 text-rose-950 shadow-sm">
      <div className="flex items-start gap-3"><ShieldAlert className="mt-0.5 shrink-0" size={22}/><div><b className="text-sm">Are you in immediate danger?</b><p className="mt-1 text-xs leading-5">Contact the appropriate local emergency services first. MatMove Support can assist with platform-related incidents but is not a police, ambulance or emergency-response service.</p></div></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      {phone?<a href={tel} className="flex min-h-[86px] items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5"><span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Phone size={21}/></span><span className="min-w-0"><b className="block text-sm text-slate-900">Call MatMove</b><small className="text-xs text-slate-500">+{phone} · Direct phone call</small></span></a>:<div className="flex min-h-[86px] items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm"><span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-400"><Phone size={21}/></span><span><b className="block text-sm text-slate-900">Call MatMove</b><small className="text-xs text-slate-500">Support phone unavailable</small></span></div>}
      {wa?<a href={wa} target="_blank" rel="noopener noreferrer" className="flex min-h-[86px] items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5"><span className="grid h-11 w-11 place-items-center rounded-xl bg-sky-50 text-sky-700"><MessageCircle size={21}/></span><span><b className="block text-sm text-slate-900">WhatsApp Support</b><small className="text-xs text-slate-500">Open MatMove's configured WhatsApp contact</small></span></a>:<div className="flex min-h-[86px] items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm"><span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-400"><MessageCircle size={21}/></span><span><b className="block text-sm text-slate-900">WhatsApp Support</b><small className="text-xs text-slate-500">Contact unavailable</small></span></div>}
    </div>
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {selected&&active?<div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold text-rose-700">Safety request #{active.ticket_number}</p><h2 className="font-bold text-slate-900">{active.subject}</h2><p className="text-xs capitalize text-slate-500">{statusLabel(active.status)} · Updated {prettyTime(active.last_message_at)}</p></div><button type="button" onClick={()=>void loadMessages(selected)} aria-label="Refresh safety messages" className="grid h-10 w-10 place-items-center rounded-xl bg-slate-50 text-slate-600"><RefreshCw size={17}/></button></div>
      <div aria-live="polite" className="max-h-[45dvh] min-h-40 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">{messages.map(message=><article key={message.id} className={message.sender_type==='customer'?'ml-5 rounded-2xl bg-emerald-100 p-3':'mr-5 rounded-2xl bg-white p-3 shadow-sm'}><p className="mb-1 text-[10px] font-bold uppercase text-slate-500">{message.sender_type==='customer'?'You':'MatMove Support'} · {prettyTime(message.created_at)}</p><p className="whitespace-pre-wrap break-words text-sm text-slate-800">{message.body}</p></article>)}</div>
      {active.status!=='resolved'&&<form onSubmit={sendReply} className="flex gap-2"><textarea aria-label="Reply to MatMove safety support" value={reply} onChange={event=>setReply(event.target.value)} rows={2} maxLength={2000} placeholder="Send an update…" className="min-h-12 min-w-0 flex-1 rounded-xl bg-slate-50 p-3 text-base"/><button type="submit" disabled={busy||!reply.trim()} aria-label="Send safety message" className="grid min-h-12 w-12 shrink-0 place-items-center rounded-xl bg-rose-700 text-white disabled:opacity-50"><Send size={18}/></button></form>}
    </div>:compose?<form onSubmit={submitIncident} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between"><h2 className="font-black text-slate-900">Report a safety concern</h2><button type="button" onClick={()=>{setCompose(false);setLocation('');}} aria-label="Close safety form" className="grid h-10 w-10 place-items-center rounded-xl bg-slate-50"><X size={18}/></button></div>
      <label className="block text-sm font-bold text-slate-700">What happened?
        <select value={issue} onChange={event=>setIssue(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl bg-slate-50 p-3 text-base"><option>Personal safety concern</option><option>Driver or passenger conduct</option><option>Road or vehicle incident</option><option>Harassment or threatening behaviour</option><option>Other urgent concern</option></select>
      </label>
      <label className="block text-sm font-bold text-slate-700">Describe the situation
        <textarea value={body} onChange={event=>setBody(event.target.value)} rows={4} maxLength={1700} required placeholder="Share what happened and how MatMove can assist…" className="mt-2 min-h-28 w-full rounded-xl bg-slate-50 p-3 text-base font-normal"/>
      </label>
      <div className="flex flex-wrap items-center gap-2">{location?<span className="text-xs font-semibold text-emerald-700">Location attached: {location}</span>:<button type="button" onClick={()=>void requestLocation()} disabled={locationBusy} className="flex min-h-10 items-center gap-2 rounded-xl bg-sky-50 px-3 text-xs font-bold text-sky-800"><MapPin size={15}/>{locationBusy?'Getting location…':'Optionally attach my location'}</button>}{location&&<button type="button" onClick={()=>setLocation('')} className="min-h-10 rounded-xl px-2 text-xs text-rose-700">Remove</button>}</div>
      <button type="submit" disabled={busy||!body.trim()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 font-bold text-white shadow-sm disabled:opacity-50">{busy?<RefreshCw className="animate-spin" size={18}/>:<ShieldAlert size={18}/>}Send safety request</button>
      <p className="text-xs leading-5 text-slate-500">Only the details you submit, including optional location, are shared with MatMove Support.</p>
    </form>:<div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3"><div><h2 className="font-black text-slate-900">Your safety requests</h2><p className="text-xs text-slate-500">Chat with MatMove Support and follow the response.</p></div><button type="button" onClick={()=>{setCompose(true);setSelected(null);setMessages([]);setBody('');setError('');}} className="flex min-h-10 items-center gap-2 rounded-xl bg-rose-700 px-3 text-xs font-bold text-white"><Plus size={16}/>New request</button></div>
      {loading?<p className="py-5 text-center text-sm text-slate-500">Loading safety requests…</p>:items.length===0?<div className="rounded-xl bg-slate-50 px-4 py-8 text-center"><ShieldAlert className="mx-auto text-slate-400" size={26}/><p className="mt-2 text-sm font-semibold text-slate-800">No safety requests yet</p><p className="mt-1 text-xs text-slate-500">Create a request to contact the MatMove Support team.</p></div>:<div className="space-y-2">{items.map(item=><button key={item.id} type="button" onClick={()=>void openConversation(item.id)} className="flex w-full items-center gap-3 rounded-xl bg-slate-50 p-3 text-left transition hover:bg-rose-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-700"><AlertTriangle size={18}/></span><span className="min-w-0 flex-1"><b className="block truncate text-sm text-slate-900">{item.subject}</b><small className="block text-xs capitalize text-slate-500">{statusLabel(item.status)} · {prettyTime(item.last_message_at)}</small><small className="mt-1 block truncate text-xs text-slate-600">{item.last_message}</small></span>{item.unread_count>0&&<span className="rounded-full bg-rose-700 px-2 py-1 text-[10px] font-black text-white">{item.unread_count}</span>}</button>)}</div>}
    </div>}
    <p className="flex items-center justify-center gap-1 text-center text-[11px] text-slate-400"><Clock3 size={12}/> Safety messages are handled by MatMove Support during staffed support hours.</p>
  </section>;
}
