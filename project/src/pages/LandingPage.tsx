import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Car, ChevronLeft, ChevronRight, Store, Truck, Navigation, Sparkles, Trophy, Download, Smartphone, ShieldCheck, Bus, CalendarDays, Briefcase } from 'lucide-react';
import PublicHomepagePosts from '@/components/PublicHomepagePosts';
import GalaRegistration from '@/components/GalaRegistration';
import { supabase } from '@/lib/supabase';
import SierraLeoneMap from '@/components/SierraLeoneMap';

const journeys=[
 {from:'Freetown',via:'Western Area',to:'Waterloo',label:'CITY JOURNEY',detail:'Explore a road journey between Freetown and Waterloo.'},
 {from:'Bo',via:'Southern Province',to:'Kenema',label:'SOUTH & EAST',detail:'Explore the road connection between Bo and Kenema.'},
 {from:'Makeni',via:'North West',to:'Port Loko',label:'NORTH WEST',detail:'Explore the road connection between Makeni and Port Loko.'}
];

const ANDROID_RELEASE_BUCKET = 'matmove-app-releases';
const ANDROID_RELEASE_PATH = 'android/MatMove.apk';

type PublicCompetition = {
 id:string;
 name:string;
 game_name:string;
 status:'registration'|'in_progress';
 capacity:number;
 registration_opens_at:string;
 registration_closes_at:string|null;
 starts_at:string|null;
 entry_fee_minor:number|null;
 prize_minor:number|null;
 registration_open:boolean;
 message:string;
};

type PublicCompetitionFeed = {
 competition?:PublicCompetition|null;
 competitions?:PublicCompetition[];
};

const services=[
 {name:'Rides',detail:'Book a Keke, okada, taxi or van for your journey.',icon:Car,illustration:'/matmove-car.svg'},
 {name:'Delivery',detail:'Move items across town with a MatMove vehicle.',icon:Truck,illustration:'/matmove-van.svg'},
 {name:'Shop local',detail:'Discover products and order from local merchants.',icon:Store,illustration:null},
 {name:'Travel to Ghana',detail:'Explore the Freetown–Accra direct bus service.',icon:Bus,illustration:null},
 {name:'Events',detail:'Discover published MatMove events and competitions.',icon:CalendarDays,illustration:null},
 {name:'Concierge',detail:'Explore additional services and request details.',icon:Briefcase,illustration:null},
 {name:'Drive with MatMove',detail:'Register as a driver and earn from trips.',icon:Navigation,illustration:'/matmove-bike.svg'},
 {name:'Merchant partners',detail:'Create a merchant account and manage orders.',icon:Store,illustration:null}
];

export function LandingPage(){
 const navigate=useNavigate();
 const [journey,setJourney]=useState(0);
 const [selectedCompetitionId,setSelectedCompetitionId]=useState<string|null>(null);
 const [sportsCompetitions,setSportsCompetitions]=useState<PublicCompetition[]>([]);
 const [androidDownloadUrl,setAndroidDownloadUrl]=useState('');
 const [androidReleaseState,setAndroidReleaseState]=useState<'checking'|'ready'|'missing'|'error'>('checking');
 useEffect(()=>{
  const timer=window.setInterval(()=>setJourney(current=>(current+1)%journeys.length),18000);
  return()=>window.clearInterval(timer);
 },[]);
 useEffect(()=>{
  let live=true;
  const refreshCompetitions=async()=>{
   try{
    const {data,error}=await supabase.rpc('matmove_sports_public_registration_info');
    if(error)throw error;
    const feed=(data||{}) as PublicCompetitionFeed;
    const rows=Array.isArray(feed.competitions)
     ? feed.competitions
     : feed.competition ? [feed.competition] : [];
    const published=rows.filter((item)=>item?.id&&['registration','in_progress'].includes(item.status));
    if(live)setSportsCompetitions(published);
   }catch{
    // Keep the last verified public list during a short network interruption.
   }
  };
  void refreshCompetitions();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refreshCompetitions();},30000);
  const refreshOnFocus=()=>void refreshCompetitions();
  const refreshWhenVisible=()=>{if(document.visibilityState==='visible')void refreshCompetitions();};
  window.addEventListener('focus',refreshOnFocus);
  document.addEventListener('visibilitychange',refreshWhenVisible);
  return()=>{
   live=false;
   window.clearInterval(timer);
   window.removeEventListener('focus',refreshOnFocus);
   document.removeEventListener('visibilitychange',refreshWhenVisible);
  };
 },[]);
 useEffect(()=>{
  let live=true;
  const loadAndroidRelease=async()=>{
   try{
    const {data,error}=await supabase.storage.from(ANDROID_RELEASE_BUCKET).list('android',{limit:20,search:'MatMove.apk'});
    if(error)throw error;
    const file=(data||[]).find(item=>item.name==='MatMove.apk');
    if(!live)return;
    if(!file){
     setAndroidDownloadUrl('');
     setAndroidReleaseState('missing');
     return;
    }
    const publicUrl=supabase.storage.from(ANDROID_RELEASE_BUCKET).getPublicUrl(ANDROID_RELEASE_PATH).data.publicUrl;
    const downloadUrl=new URL(publicUrl);
    downloadUrl.searchParams.set('download','MatMove.apk');
    downloadUrl.searchParams.set('v',file.updated_at||file.created_at||'1');
    setAndroidDownloadUrl(downloadUrl.toString());
    setAndroidReleaseState('ready');
   }catch{
    if(live){
     setAndroidDownloadUrl('');
     setAndroidReleaseState('error');
    }
   }
  };
  void loadAndroidRelease();
  return()=>{live=false;};
 },[]);
 const item=journeys[journey];
 const change=(step:number)=>setJourney(current=>(current+step+journeys.length)%journeys.length);
 return <main className="mm-landing-motion min-h-screen overflow-hidden bg-[#f5f8f7] font-sans text-slate-950">
  <nav className="mm-landing-header mm-landing-reveal mm-landing-reveal-1 mx-auto max-w-7xl px-5 py-4 sm:px-8">
   <a href="/" className="mm-landing-brand flex items-center gap-3" aria-label="MatMove home"><img src="/logo.jpg" alt="MatMove" className="mm-landing-logo h-12 w-auto object-contain"/><span className="hidden text-xs font-bold uppercase tracking-[.2em] text-emerald-800 sm:block">MOVEMENT MADE EASY.</span></a>
   <div className="mm-landing-actions flex items-center gap-2"><button onClick={()=>navigate('/login')} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-700 hover:bg-white">Log in</button><button onClick={()=>navigate('/signup')} className="min-h-11 rounded-xl bg-[#1554a0] px-5 text-sm font-bold text-white shadow-lg shadow-blue-900/15 hover:bg-[#10427f]">Get started <ArrowRight className="ml-1 inline" size={16}/></button></div>
  </nav>

  {sportsCompetitions.length>0&&<section aria-labelledby="matmove-live-competitions-title" className="mx-auto max-w-7xl px-5 pb-3 sm:px-8">
   <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
    <div><p className="text-[10px] font-black uppercase tracking-[.18em] text-emerald-700">Published by MatMove Sports</p><h2 id="matmove-live-competitions-title" className="mt-1 text-xl font-black tracking-tight text-slate-950 sm:text-2xl">Current competitions</h2></div>
    <span className="text-xs font-semibold text-slate-500">{sportsCompetitions.length} active {sportsCompetitions.length===1?'competition':'competitions'}</span>
   </div>
   <div className="grid gap-3 lg:grid-cols-2">
    {sportsCompetitions.map((competition)=>(
     <article key={competition.id} className="flex min-w-0 flex-col justify-between gap-5 overflow-hidden rounded-[1.7rem] border border-emerald-200/80 bg-[linear-gradient(115deg,#0c1e31_0%,#123b43_58%,#155c4e_100%)] p-5 text-white shadow-[0_16px_42px_rgba(13,47,57,.14)] sm:flex-row sm:items-center sm:p-6">
      <div className="flex min-w-0 items-start gap-3">
       <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-emerald-200"><Trophy size={23}/></span>
       <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-black uppercase tracking-[.17em] text-emerald-200">{competition.game_name}</span><span className={'rounded-full px-2.5 py-1 text-[10px] font-extrabold '+(competition.status==='in_progress'?'bg-sky-200 text-sky-950':competition.registration_open?'bg-emerald-300 text-emerald-950':'bg-amber-200 text-amber-950')}>{competition.status==='in_progress'?'In progress':competition.registration_open?'Registration open':competition.registration_opens_at&&new Date(competition.registration_opens_at).getTime()>Date.now()?'Coming soon':'Registration closed'}</span></div>
        <h3 className="mt-1 break-words text-lg font-black tracking-tight sm:text-xl">{competition.name}</h3>
        <p className="mt-1 text-xs leading-5 text-slate-200">{competition.status==='in_progress'?'Follow the competition while matches are underway.':competition.registration_open?'Applications are open. Review the requirements and apply to take part.':competition.registration_opens_at&&new Date(competition.registration_opens_at).getTime()>Date.now()?'Registration has not opened yet. Check the opening date before applying.':'Registration is closed for this competition.'}</p>
       </div>
      </div>
      <button type="button" onClick={()=>setSelectedCompetitionId(competition.id)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 font-extrabold text-[#082b1b] shadow-lg shadow-black/15 transition hover:-translate-y-0.5 hover:bg-[#48e17f]">{competition.status==='in_progress'?'View competition':competition.registration_open?'Apply now':'Competition details'} <ArrowRight size={16}/></button>
     </article>
    ))}
   </div>
  </section>}

  <section className="mm-landing-hero-section mx-auto grid max-w-7xl items-center gap-10 px-5 pb-16 pt-8 sm:px-8 lg:grid-cols-[.92fr_1.08fr] lg:gap-14 lg:pb-24 lg:pt-14">
   <div className="mm-landing-hero-copy relative z-10">
    <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3 py-2 text-xs font-bold uppercase tracking-[.16em] text-emerald-800"><Sparkles size={15}/> Movement made easy in Sierra Leone</p>
    <h1 className="mm-landing-reveal mm-landing-reveal-2 font-display max-w-2xl text-5xl font-black leading-[1.02] tracking-[-.055em] text-slate-950 sm:text-6xl lg:text-7xl">Your world moves. <span className="text-[#168163]">MatMove moves with you.</span></h1>
    <p className="mm-landing-reveal mm-landing-reveal-3 mt-6 max-w-xl text-lg leading-8 text-slate-600">One connected place for rides, earning, food, deliveries, rentals and travel. Built around the way Sierra Leone moves.</p>
    <div className="mm-landing-reveal mm-landing-reveal-4 mt-8 flex flex-wrap gap-3"><button onClick={()=>navigate('/signup')} className="inline-flex min-h-14 items-center gap-3 rounded-2xl bg-[#1554a0] px-7 text-base font-bold text-white shadow-xl shadow-blue-900/20 transition hover:-translate-y-0.5 hover:bg-[#10427f]">Create your account <ArrowRight size={19}/></button><button onClick={()=>navigate('/login')} className="min-h-14 rounded-2xl border border-slate-300 bg-white px-7 font-bold text-slate-800 hover:border-slate-400">I already have an account</button></div>
    <div className="mm-landing-reveal mm-landing-reveal-5 mt-9 flex flex-wrap gap-x-6 gap-y-3 text-xs font-semibold text-slate-500"><span>Ride across town</span><span>Earn on your schedule</span><span>Support local business</span></div>
   </div>

   <div className="relative min-w-0">
    <div className="absolute -inset-5 rounded-[2.5rem] bg-gradient-to-br from-emerald-200/80 via-sky-100 to-blue-100 blur-2xl"/>
    <section className="relative overflow-hidden rounded-[2.25rem] border border-white/70 bg-white p-3 text-slate-900 shadow-[0_28px_90px_rgba(10,34,56,.18)] sm:p-4" aria-label="Geographic MatMove routes across Sierra Leone">
    <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-3 pt-1">
     <div><span className="text-[10px] font-black tracking-[.17em] text-emerald-700">MOVEMENT MADE EASY</span><p className="mt-1 text-sm font-bold text-slate-800">Connecting places across Sierra Leone</p></div>
     <span className="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[9px] font-extrabold tracking-wide text-emerald-800">ROAD ROUTE PREVIEW · NOT LIVE</span>
    </div>
    <SierraLeoneMap routeIndex={journey} playing heightClassName="h-[270px] sm:h-[370px]" />
    <div className="mt-3 flex items-center justify-between gap-3 px-1">
     <div className="min-w-0"><p className="text-sm font-extrabold text-slate-900">{item.from} <span className="text-emerald-700">→</span> {item.to}</p><p className="mt-1 text-xs leading-5 text-slate-500">{item.detail}</p></div>
     <div className="flex shrink-0 gap-2"><button type="button" onClick={()=>change(-1)} aria-label="Previous route" className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"><ChevronLeft size={19}/></button><button type="button" onClick={()=>change(1)} aria-label="Next route" className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"><ChevronRight size={19}/></button></div>
    </div>
    <div className="mt-3 flex gap-2 px-1">{journeys.map((j,i)=><button key={j.from} type="button" aria-label={'Show '+j.from+' route'} aria-current={i===journey?'true':undefined} onClick={()=>setJourney(i)} className={i===journey?'h-1.5 flex-1 rounded-full bg-emerald-600':'h-1.5 flex-1 rounded-full bg-slate-200'}/>)}</div>
   </section>
   </div>
  </section>

  <section id="install-matmove" className="mm-landing-reveal mm-landing-reveal-2" aria-labelledby="install-matmove-title" className="mx-auto max-w-7xl px-5 pb-8 pt-2 sm:px-8 sm:pb-12">
   <div className="mb-5 max-w-2xl"><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-700">Get MatMove on your phone</p><h2 id="install-matmove-title" className="font-display mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Install MatMove in a few simple steps.</h2><p className="mt-2 text-sm leading-6 text-slate-600">Choose your phone and follow the instructions below.</p></div>
   <div className="grid gap-4 lg:grid-cols-2">
    <article className="rounded-[1.7rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
     <div className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><Smartphone size={23}/></span><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-700">Android</p><h3 className="text-lg font-black text-slate-950">Download and install</h3></div></div>
     <p className="mt-4 text-sm leading-6 text-slate-600">Download the official MatMove APK directly from MatMove, then follow the installation prompts on your phone.</p>
     {androidDownloadUrl ? <a href={androidDownloadUrl} download="MatMove.apk" className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1554a0] px-4 font-bold text-white transition hover:bg-[#10427f]"><Download size={18}/> Install MatMove for Android</a> : <div role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">{androidReleaseState==='checking' ? 'Checking the official MatMove APK…' : androidReleaseState==='error' ? 'The Android release could not be checked. Please try again shortly.' : 'The Android installer is being prepared. Please check back shortly.'}</div>}
     <ol className="mt-5 space-y-3 text-sm leading-6 text-slate-700">
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-black text-emerald-800">1</span><span>Tap <b>Install MatMove for Android</b> and wait for MatMove.apk to finish downloading.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-black text-emerald-800">2</span><span>Open the downloaded file. If Android asks, allow your browser or Files app to install this app, then return to the installer.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-black text-emerald-800">3</span><span>Tap <b>Install</b>. When installation finishes, tap <b>Open</b> to start using MatMove.</span></li>
     </ol>
     <div className="mt-5 flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5"><ShieldCheck size={19} className="mt-0.5 shrink-0 text-emerald-700"/><p className="text-xs leading-5 text-slate-600">Android may show a notice because this app is being installed directly rather than through Google Play. This is expected for an official APK. Only continue when the file came from MatMove’s official download link. Keep Play Protect enabled and stop if your phone says the app is harmful or blocks the installation.</p></div>
    </article>
    <article className="rounded-[1.7rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
     <div className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-800"><Smartphone size={23}/></span><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-sky-700">iPhone</p><h3 className="text-lg font-black text-slate-950">Add MatMove to your Home Screen</h3></div></div>
     <p className="mt-4 text-sm leading-6 text-slate-600">Open MatMove in Safari or Chrome, then add it to your Home Screen so you can launch it from its own icon.</p>
     <ol className="mt-5 space-y-3 text-sm leading-6 text-slate-700">
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">1</span><span>Open <b>Safari</b> or <b>Chrome</b> on your iPhone and visit <a href="https://matmove.space" className="font-bold text-[#1554a0] underline underline-offset-2">matmove.space</a>.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">2</span><span>Tap the browser’s <b>Share</b> button.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">3</span><span>Choose <b>Add to Home Screen</b> from the share options.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">4</span><span>Tap <b>Add</b>. The MatMove icon will appear on your Home Screen; tap it whenever you want to open MatMove.</span></li>
     </ol>
     <div className="mt-5 rounded-xl border border-sky-100 bg-sky-50 p-3.5 text-xs leading-5 text-sky-900">This adds MatMove to your Home Screen for quick access. It does not require an App Store download.</div>
    </article>
   </div>
  </section>

  <PublicHomepagePosts/>

  <section className="mm-landing-reveal mm-landing-reveal-2 mx-auto max-w-7xl px-5 py-12 sm:px-8"><div className="mb-5"><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-700">MatMove fleet</p><h2 className="font-display mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Choose your way to move.</h2><p className="mt-2 text-sm text-slate-500">A ride for every road and every day.</p></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[{label:'Keke',src:'/matmove-keke.svg',detail:'Easy city trips'},{label:'Okada',src:'/matmove-bike.svg',detail:'Quick solo trips'},{label:'Taxi / Car',src:'/matmove-car.svg',detail:'Comfortable journeys'},{label:'Van',src:'/matmove-van.svg',detail:'Extra room' }].map(item=><div key={item.label} className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-1 hover:shadow-lg"><div className="flex h-28 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-50 via-white to-emerald-50"><img src={item.src} alt={`MatMove ${item.label}`} className="h-24 w-full object-contain"/></div><p className="mt-3 text-sm font-black text-slate-950">{item.label}</p><p className="mt-1 text-xs text-slate-500">{item.detail}</p></div>)}</div></section>
  <section className="mm-landing-reveal mm-landing-reveal-2 border-y border-slate-200 bg-white py-16 sm:py-20">
   <div className="mx-auto max-w-7xl px-5 sm:px-8"><div className="mb-9 max-w-2xl"><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-700">One platform, many ways to move</p><h2 className="font-display mt-3 text-3xl font-black tracking-tight sm:text-4xl">More than a ride. A whole city connected.</h2><p className="mt-3 leading-7 text-slate-500">Start with what you need today. Your MatMove account brings your services and activity together.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{services.map((service,i)=>{const Icon=service.icon;return <div key={service.name} className="group rounded-3xl border border-slate-200 bg-[#fbfdfc] p-5 transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lg"><div className="flex h-16 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-50 via-white to-sky-50">{service.illustration?<img src={service.illustration} alt="" className="h-14 w-[4.5rem] object-contain drop-shadow-sm"/>:<Icon size={25} strokeWidth={1.9} className="text-emerald-800"/>}</div><h3 className="mt-4 text-lg font-extrabold">{service.name}</h3><p className="mt-1 text-sm text-slate-500">{service.detail}</p></div>})}</div>
    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#eaf4f1] p-6"><div><h3 className="text-xl font-black">Ready to move with MatMove?</h3><p className="mt-1 text-sm text-slate-600">Create your account and choose the services that fit you.</p></div><button onClick={()=>navigate('/signup')} className="min-h-12 rounded-xl bg-[#1554a0] px-5 font-bold text-white">Get started <ArrowRight className="ml-1 inline" size={17}/></button></div>
   </div>
  </section>
  <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-xs text-slate-500 sm:px-8"><span>© {new Date().getFullYear()} MatMove · Sierra Leone</span><span>Moving people, businesses and communities forward.</span></footer>
  <GalaRegistration open={!!selectedCompetitionId} competitionId={selectedCompetitionId} onClose={()=>setSelectedCompetitionId(null)}/>
 </main>;
}
