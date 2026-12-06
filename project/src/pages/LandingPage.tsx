import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Car, ChevronLeft, ChevronRight, Store, Truck, Navigation, Sparkles, Trophy, Download, Smartphone, ShieldCheck, Bus, CalendarDays, Briefcase, MapPin, Package, Plane, Users } from 'lucide-react';
import PublicHomepagePosts from '@/components/PublicHomepagePosts';
import GalaRegistration from '@/components/GalaRegistration';
import { supabase } from '@/lib/supabase';
import SierraLeoneMap from '@/components/SierraLeoneMap';
import { useAuth, customerPath } from '@/context/AuthContext';

const journeys=[
 {from:'Freetown',via:'Western Area',to:'Bo',label:'FREETOWN → BO',detail:'Follow a verified road route from the Western Area to Bo.'},
 {from:'Freetown',via:'North',to:'Makeni',label:'FREETOWN → MAKENI',detail:'Follow the northern road connection to Makeni.'},
 {from:'Freetown',via:'Eastern Province',to:'Kenema',label:'FREETOWN → KENEMA',detail:'Explore the road journey east to Kenema.'},
 {from:'Bo',via:'Eastern Province',to:'Kenema',label:'BO → KENEMA',detail:'Explore the regional road link between Bo and Kenema.'},
 {from:'Makeni',via:'Kono District',to:'Koidu',label:'MAKENI → KONO',detail:'Follow the road toward Kono District and Koidu.'}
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

const vehicleShowcase=[
 {key:'keke' as const,label:'Keke',category:'City rides',headline:'A familiar way to move around town.',detail:'Explore Keke passenger journeys using MatMove’s existing ride request flow.',src:'/matmove-keke.svg',scene:'keke'},
 {key:'bike' as const,label:'Bike',category:'Motorbike rides',headline:'Make your next journey a lighter ride.',detail:'Choose Bike in the existing ride request flow and review the trip details before confirming.',src:'/matmove-bike.svg',scene:'bike'},
 {key:'car' as const,label:'Car',category:'Passenger rides',headline:'A comfortable ride, arranged in MatMove.',detail:'Request a passenger journey and review the route and fare in the existing booking experience.',src:'/matmove-car.svg',scene:'car'},
 {key:'van' as const,label:'Van',category:'Delivery and logistics',headline:'Move goods with MatMove.',detail:'Open the existing delivery flow to arrange goods movement and review your request.',src:'/matmove-van.svg',scene:'van'}
];

export function LandingPage(){
 const navigate=useNavigate();
 const {session}=useAuth();
 const [journey,setJourney]=useState(0);
 const vehicleTrackRef=useRef<HTMLDivElement>(null);
 const landingContentRef=useRef<HTMLDivElement>(null);
 const [activeVehicle,setActiveVehicle]=useState(0);
 const [activeService,setActiveService]=useState<'Rides'|'Delivery'|'Cargo'|'Travel'>('Rides');
 const [selectedCompetitionId,setSelectedCompetitionId]=useState<string|null>(null);
 const [sportsCompetitions,setSportsCompetitions]=useState<PublicCompetition[]>([]);
 const [androidDownloadUrl,setAndroidDownloadUrl]=useState('');
 const [androidReleaseState,setAndroidReleaseState]=useState<'checking'|'ready'|'missing'|'error'>('checking');
 useEffect(()=>{
  const timer=window.setInterval(()=>setJourney(current=>(current+1)%journeys.length),30000);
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
 const openVehicleBooking=(vehicle:'keke'|'bike'|'car'|'van')=>{
  try{
   sessionStorage.setItem('matmove:requested-vehicle-type',vehicle);
   if(session){localStorage.removeItem('matmove:requested-vehicle-type');localStorage.removeItem('matmove:post-auth-section');}
   else{localStorage.setItem('matmove:requested-vehicle-type',vehicle);localStorage.setItem('matmove:post-auth-section','ride');}
  }catch{/* The existing booking form still opens with its normal default. */}
  navigate(session ? `${customerPath(session)}?section=ride` : '/login?next=ride');
 };
 useEffect(()=>{
  const track=vehicleTrackRef.current;
  if(!track)return;
  let frame=0;
  const updateActive=()=>{
   if(frame)cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    const next=Math.max(0,Math.min(vehicleShowcase.length-1,Math.round(track.scrollLeft/Math.max(1,track.clientWidth))));
    setActiveVehicle(current=>current===next?current:next);
    frame=0;
   });
  };
  track.addEventListener('scroll',updateActive,{passive:true});
  return()=>{track.removeEventListener('scroll',updateActive);if(frame)cancelAnimationFrame(frame);};
 },[]);
 const goToVehicle=(index:number)=>{
  const track=vehicleTrackRef.current;
  if(!track)return;
  const next=Math.max(0,Math.min(vehicleShowcase.length-1,index));
  track.scrollTo({left:next*track.clientWidth,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  setActiveVehicle(next);
 };
 useEffect(()=>{
  const root=landingContentRef.current;
  if(!root)return;
  const targets=Array.from(root.querySelectorAll<HTMLElement>('[data-mm-reveal]'));
  const revealAll=()=>targets.forEach(element=>element.classList.add('is-visible'));
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||typeof IntersectionObserver==='undefined'){
   revealAll();
   return;
  }
  const observer=new IntersectionObserver(entries=>{
   entries.forEach(entry=>{
    if(entry.isIntersecting){
     (entry.target as HTMLElement).classList.add('is-visible');
     observer.unobserve(entry.target);
    }
   });
  },{threshold:0.12,rootMargin:'0px 0px -7% 0px'});
  targets.forEach(element=>observer.observe(element));
  return()=>observer.disconnect();
 },[]);
 return <main className="mm-landing-motion mm-geospatial-landing relative min-h-[100dvh] overflow-x-hidden bg-[#f4fbf8] font-sans text-[#16364b]">
  <nav className="mm-landing-header mm-landing-reveal mm-landing-reveal-1 sticky inset-x-0 top-0 z-50 mx-auto flex min-h-[4.5rem] max-w-none items-center justify-between px-5 py-3 sm:px-8">
   <a href="/" className="mm-landing-brand flex items-center gap-3" aria-label="MatMove home"><img src="/logo.jpg" alt="MatMove" className="mm-landing-logo h-12 w-auto object-contain"/><span className="hidden text-xs font-bold uppercase tracking-[.2em] text-emerald-800 sm:block">MOVEMENT MADE EASY.</span></a>
   <div className="mm-landing-actions flex items-center gap-2"><button onClick={()=>navigate('/login')} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-700 hover:bg-white">Log in</button><button onClick={()=>navigate('/signup')} className="min-h-11 rounded-xl bg-[#0f9f75] px-5 text-sm font-bold text-white shadow-lg shadow-blue-900/15 hover:bg-[#087b5a]">Get started <ArrowRight className="ml-1 inline" size={16}/></button></div>
  </nav>

  <div ref={landingContentRef} className="mm-landing-content" aria-label="Explore MatMove features">
  {sportsCompetitions.length>0&&<section aria-labelledby="matmove-live-competitions-title" className="mx-auto max-w-7xl px-5 pb-3 sm:px-8">
   <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
    <div><p className="text-[10px] font-black uppercase tracking-[.18em] text-emerald-700">Published by MatMove Sports</p><h2 id="matmove-live-competitions-title" className="mt-1 text-xl font-black tracking-tight text-slate-950 sm:text-2xl">Current competitions</h2></div>
    <span className="text-xs font-semibold text-slate-500">{sportsCompetitions.length} active {sportsCompetitions.length===1?'competition':'competitions'}</span>
   </div>
   <div className="grid gap-3 lg:grid-cols-2">
    {sportsCompetitions.map((competition)=>(
     <article key={competition.id} className="flex min-w-0 flex-col justify-between gap-5 overflow-hidden rounded-[1.7rem] border border-emerald-200/80 bg-[linear-gradient(115deg,#0d8c69_0%,#1479a7_58%,#087b5a_100%)] p-5 text-white shadow-[0_16px_42px_rgba(13,47,57,.14)] sm:flex-row sm:items-center sm:p-6">
      <div className="flex min-w-0 items-start gap-3">
       <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-emerald-200"><Trophy size={23}/></span>
       <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-black uppercase tracking-[.17em] text-emerald-200">{competition.game_name}</span><span className={'rounded-full px-2.5 py-1 text-[10px] font-extrabold '+(competition.status==='in_progress'?'bg-sky-200 text-sky-950':competition.registration_open?'bg-emerald-300 text-emerald-950':'bg-amber-200 text-amber-950')}>{competition.status==='in_progress'?'In progress':competition.registration_open?'Registration open':competition.registration_opens_at&&new Date(competition.registration_opens_at).getTime()>Date.now()?'Coming soon':'Registration closed'}</span></div>
        <h3 className="mt-1 break-words text-lg font-black tracking-tight sm:text-xl">{competition.name}</h3>
        <p className="mt-1 text-xs leading-5 text-slate-200">{competition.status==='in_progress'?'Follow the competition while matches are underway.':competition.registration_open?'Applications are open. Review the requirements and apply to take part.':competition.registration_opens_at&&new Date(competition.registration_opens_at).getTime()>Date.now()?'Registration has not opened yet. Check the opening date before applying.':'Registration is closed for this competition.'}</p>
       </div>
      </div>
      <button type="button" onClick={()=>setSelectedCompetitionId(competition.id)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0f9f75] px-4 font-extrabold text-[#ffffff] shadow-lg shadow-black/15 transition hover:-translate-y-0.5 hover:bg-[#48e17f]">{competition.status==='in_progress'?'View competition':competition.registration_open?'Apply now':'Competition details'} <ArrowRight size={16}/></button>
     </article>
    ))}
   </div>
  </section>}

  <section className="mm-geo-hero mm-landing-hero-section mx-auto grid max-w-[1500px] items-center gap-9 px-5 pb-12 pt-8 sm:px-8 lg:grid-cols-[.82fr_1.18fr] lg:gap-10 lg:px-10 lg:pb-16 lg:pt-12">
   <div className="mm-geo-hero-copy relative z-10">
    <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.06] px-3 py-2 text-[10px] font-black uppercase tracking-[.19em] text-[#0f9f75]"><span className="h-1.5 w-1.5 rounded-full bg-[#0f9f75] shadow-[0_0_12px_#0f9f75]"/>Movement Made Easy.</p>
    <h1 className="mm-landing-reveal mm-landing-reveal-2 max-w-2xl text-4xl font-black leading-[1.02] tracking-[-.055em] text-white sm:text-5xl xl:text-[4.2rem]">Move Across Sierra Leone. <span className="text-[#0f9f75]">Everything Made Easy.</span></h1>
    <p className="mm-landing-reveal mm-landing-reveal-3 mt-6 max-w-xl text-base leading-7 text-slate-300 sm:text-lg">Your trusted platform for transportation, delivery, logistics and travel services.</p>
    <div className="mm-landing-reveal mm-landing-reveal-4 mt-8 flex flex-wrap gap-3">
      <button type="button" onClick={()=>openVehicleBooking('car')} className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-[#0f9f75] px-6 text-sm font-black text-white shadow-[0_10px_32px_rgba(15,159,117,.18)] transition hover:-translate-y-0.5 hover:bg-[#58bce9]">Book a Ride <ArrowUpRight size={18}/></button>
      <button type="button" onClick={()=>document.getElementById('vehicle-experience')?.scrollIntoView({behavior:'smooth',block:'start'})} className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-white px-6 text-sm font-bold text-[#176184] shadow-[0_8px_24px_rgba(24,86,110,.08)] transition hover:bg-[#eaf8f3]">Explore vehicles <ChevronRight size={17} className="text-[#1599c8]"/></button>
    </div>
    <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-[11px] font-bold uppercase tracking-[.12em] text-slate-400"><span>People</span><span className="text-[#0f9f75]">·</span><span>Business</span><span className="text-[#0f9f75]">·</span><span>Movement</span></div>
   </div>
   <div id="district-explorer" className="mm-geo-map-panel relative min-w-0 scroll-mt-6">
    <div className="mm-geo-map-topline flex flex-wrap items-end justify-between gap-3 px-1 pb-3">
      <div><p className="text-[9px] font-black uppercase tracking-[.2em] text-[#0f9f75]">Explore the country</p><h2 className="mt-1 text-lg font-extrabold text-white sm:text-xl">One map. Sixteen districts. More ways to move.</h2></div>
      <span className="rounded-full border border-white/15 bg-white/[.04] px-3 py-1.5 text-[9px] font-bold uppercase tracking-[.12em] text-slate-300">Official district geography</span>
    </div>
    <div className="mm-geo-service-select mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Choose a MatMove service to explore">
      {([
        {name:'Rides' as const,icon:Car,desc:'Passenger journeys'},
        {name:'Delivery' as const,icon:Truck,desc:'Local deliveries'},
        {name:'Cargo' as const,icon:Package,desc:'Goods movement'},
        {name:'Travel' as const,icon:Plane,desc:'Long-distance trips'}
      ]).map(service=>{const Icon=service.icon;const active=activeService===service.name;return <button key={service.name} type="button" aria-pressed={active} onClick={()=>setActiveService(service.name)} className={active?'mm-geo-service-card is-active':'mm-geo-service-card'}><span className="flex items-center gap-2"><Icon size={17}/><strong>{service.name}</strong></span><small>{service.desc}</small></button>;})}
    </div>
    <div className="mm-geo-map-shell rounded-[1.5rem] border border-white/15 bg-[#101923] p-2.5 shadow-[0_30px_90px_rgba(0,0,0,.36)] sm:p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-[10px] font-bold text-slate-300"><span className="h-2 w-2 rounded-full bg-[#0f9f75] shadow-[0_0_10px_#0f9f75]"/>{activeService} exploration</div>
        <span className="text-[9px] font-semibold uppercase tracking-[.12em] text-slate-500">Select a district or town</span>
      </div>
      <SierraLeoneMap routeIndex={journey} activeService={activeService} playing compact heightClassName="h-[260px] sm:h-[340px] lg:h-[390px]"/>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-3">
        <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[.15em] text-[#0f9f75]">{item.label}</p><p className="mt-1 truncate text-sm font-extrabold text-white">{item.from} <span className="text-[#0f9f75]">→</span> {item.to}</p><p className="mt-1 text-[10px] leading-5 text-slate-400">{item.detail}</p></div>
        <div className="flex shrink-0 gap-2"><button type="button" onClick={()=>change(-1)} aria-label="Previous verified road route" className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-white/[.04] text-white hover:border-[#0f9f75]/60 hover:text-[#0f9f75]"><ChevronLeft size={19}/></button><button type="button" onClick={()=>change(1)} aria-label="Next verified road route" className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-white/[.04] text-white hover:border-[#0f9f75]/60 hover:text-[#0f9f75]"><ChevronRight size={19}/></button></div>
      </div>
      <div className="mt-3 flex gap-2 px-1">{journeys.map((route,i)=><button key={route.label} type="button" aria-label={'Show route '+route.label} aria-current={i===journey?'true':undefined} onClick={()=>setJourney(i)} className={i===journey?'h-1.5 flex-1 rounded-full bg-[#0f9f75]':'h-1.5 flex-1 rounded-full bg-white/15 hover:bg-white/35'}/>)}</div>
    </div>
    <p className="mt-2 text-[9px] leading-5 text-slate-500">Route animation uses returned driving-road geometry where available. It is not a live vehicle tracker and does not indicate current driver availability.</p>
   </div>
  </section>

  <section id="vehicle-experience" data-mm-reveal className="mm-vehicle-showcase" aria-labelledby="mm-vehicle-showcase-title">
   <div className="mm-vehicle-showcase-heading">
    <div><p className="mm-vehicle-kicker">Explore MatMove mobility</p><h2 id="mm-vehicle-showcase-title">Four ways to move. One connected platform.</h2><p>Swipe through each vehicle scene and open the matching MatMove request flow.</p></div>
    <div className="mm-vehicle-scene-controls">
     <span aria-live="polite" className="mm-vehicle-scene-count">{String(activeVehicle+1).padStart(2,'0')} <span>/ 04</span></span>
     <button type="button" aria-label="Previous vehicle scene" disabled={activeVehicle===0} onClick={()=>goToVehicle(activeVehicle-1)}><ChevronLeft size={18}/></button>
     <button type="button" aria-label="Next vehicle scene" disabled={activeVehicle===vehicleShowcase.length-1} onClick={()=>goToVehicle(activeVehicle+1)}><ChevronRight size={18}/></button>
    </div>
   </div>
   <div ref={vehicleTrackRef} className="mm-vehicle-scenes" role="region" aria-roledescription="carousel" aria-label="Swipe between Keke, Bike, Car and Van" tabIndex={0}
    onKeyDown={event=>{if(event.target!==event.currentTarget)return;if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();goToVehicle(activeVehicle+(event.key==='ArrowRight'?1:-1));}}}>
    {vehicleShowcase.map(vehicle=><article key={vehicle.key} data-mm-reveal className={`mm-vehicle-scene mm-vehicle-scene-${vehicle.scene}`}>
     <div className="mm-vehicle-scene-copy">
      <p className="mm-vehicle-scene-category">{vehicle.category}</p>
      <h3>{vehicle.headline}</h3>
      <p className="mm-vehicle-scene-description">{vehicle.detail}</p>
      <div className="mm-vehicle-service-note"><span className="mm-vehicle-note-mark"/><span>Connected to the existing MatMove booking experience</span></div>
      <button type="button" onClick={()=>openVehicleBooking(vehicle.key)} className="mm-vehicle-book-button">Book {vehicle.label}<ArrowUpRight size={18}/></button>
     </div>
     <div className="mm-vehicle-environment" aria-hidden="true">
      <div className="mm-vehicle-horizon"><span/><span/><span/><span/><span/></div>
      <div className="mm-vehicle-orbit mm-vehicle-orbit-one"/><div className="mm-vehicle-orbit mm-vehicle-orbit-two"/>
      <div className="mm-vehicle-road"><span className="mm-vehicle-road-markings"/></div>
      <img src={vehicle.src} alt="" className={`mm-vehicle-artwork mm-vehicle-artwork-${vehicle.key}`}/>
      <span className="mm-vehicle-environment-label">MATMOVE · MOVEMENT MADE EASY</span>
     </div>
    </article>)}
   </div>
   <p className="mm-vehicle-swipe-cue">Swipe left or right to explore every vehicle. Use the arrows to move between scenes.</p>
  </section>

  <section data-mm-reveal className="mm-geo-how mx-auto max-w-7xl px-5 py-14 sm:px-8 lg:py-20">
    <div className="mb-7 max-w-2xl"><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#0f9f75]">How MatMove works</p><h2 className="mt-2 text-2xl font-black tracking-tight text-white sm:text-3xl">Plan. Connect. Move.</h2><p className="mt-3 text-sm leading-6 text-slate-400">A clear, connected way to arrange journeys and services across Sierra Leone.</p></div>
    <div className="grid gap-3 md:grid-cols-3">{[{n:'01',title:'Choose your service',copy:'Select a ride, delivery, cargo or travel service.'},{n:'02',title:'Set your locations',copy:'Choose your pickup, destination or delivery details.'},{n:'03',title:'Confirm and move',copy:'Review the details, confirm your request and follow its progress in MatMove.'}].map(step=><article key={step.n} className="mm-geo-step"><span>{step.n}</span><h3>{step.title}</h3><p>{step.copy}</p></article>)}</div>
  </section>

  <section data-mm-reveal className="mm-geo-destinations mx-auto max-w-7xl px-5 py-14 sm:px-8 lg:py-18">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#0f9f75]">Popular destinations</p><h2 className="mt-2 text-2xl font-black text-white sm:text-3xl">Explore the places that connect us.</h2></div><button type="button" onClick={()=>document.getElementById('district-explorer')?.scrollIntoView({behavior:'smooth'})} className="text-xs font-bold text-[#0f9f75] hover:text-white">Open district explorer <ArrowUpRight size={14} className="inline"/></button></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{[{name:'Freetown',to:'Bo',route:0},{name:'Makeni',to:'Koidu',route:4},{name:'Bo',to:'Kenema',route:3},{name:'Freetown',to:'Makeni',route:1},{name:'Freetown',to:'Kenema',route:2}].map(d=><button type="button" key={d.name+d.to} onClick={()=>{setJourney(d.route);document.getElementById('district-explorer')?.scrollIntoView({behavior:'smooth'});}} className="mm-geo-destination"><span>{d.name}</span><ArrowRight size={15}/><strong>{d.to}</strong></button>)}</div>
  </section>

  <section data-mm-reveal className="mm-geo-join mx-auto grid max-w-7xl gap-3 px-5 py-10 sm:px-8 md:grid-cols-2">
    <article className="mm-geo-join-card"><Users size={24}/><p className="mt-4 text-[10px] font-black uppercase tracking-[.18em]">Drive with MatMove</p><h2>Turn your time on the road into opportunity.</h2><p>Apply to join the driver network and receive eligible trip requests.</p><button type="button" onClick={()=>navigate('/signup')} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0f9f75] px-4 text-sm font-extrabold text-[#ffffff]">Become a Driver <ArrowUpRight size={16}/></button></article>
    <article className="mm-geo-join-card"><Store size={24}/><p className="mt-4 text-[10px] font-black uppercase tracking-[.18em]">Merchant partners</p><h2>Bring your business into the MatMove network.</h2><p>Set up a merchant account to manage products, orders and customer requests.</p><button type="button" onClick={()=>navigate('/signup')} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/[.05] px-4 text-sm font-extrabold text-white">Become a Merchant <ArrowUpRight size={16}/></button></article>
  </section>
  <section id="install-matmove" data-mm-reveal aria-labelledby="install-matmove-title" className="mm-landing-reveal mm-landing-reveal-2 mx-auto max-w-7xl px-5 pb-8 pt-2 sm:px-8 sm:pb-12">
   <div className="mb-5 max-w-2xl"><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-700">Get MatMove on your phone</p><h2 id="install-matmove-title" className="font-display mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Install MatMove in a few simple steps.</h2><p className="mt-2 text-sm leading-6 text-slate-600">Choose your phone and follow the instructions below.</p></div>
   <div className="grid gap-4 lg:grid-cols-2">
    <article className="rounded-[1.7rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
     <div className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><Smartphone size={23}/></span><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-700">Android</p><h3 className="text-lg font-black text-slate-950">Download and install</h3></div></div>
     <p className="mt-4 text-sm leading-6 text-slate-600">Download the official MatMove APK directly from MatMove, then follow the installation prompts on your phone.</p>
     {androidDownloadUrl ? <a href={androidDownloadUrl} download="MatMove.apk" className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0f9f75] px-4 font-bold text-white transition hover:bg-[#087b5a]"><Download size={18}/> Install MatMove for Android</a> : <div role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">{androidReleaseState==='checking' ? 'Checking the official MatMove APK…' : androidReleaseState==='error' ? 'The Android release could not be checked. Please try again shortly.' : 'The Android installer is being prepared. Please check back shortly.'}</div>}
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
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">1</span><span>Open <b>Safari</b> or <b>Chrome</b> on your iPhone and visit <a href="https://matmove.space" className="font-bold text-[#0f9f75] underline underline-offset-2">matmove.space</a>.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">2</span><span>Tap the browser’s <b>Share</b> button.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">3</span><span>Choose <b>Add to Home Screen</b> from the share options.</span></li>
      <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-black text-sky-800">4</span><span>Tap <b>Add</b>. The MatMove icon will appear on your Home Screen; tap it whenever you want to open MatMove.</span></li>
     </ol>
     <div className="mt-5 rounded-xl border border-sky-100 bg-sky-50 p-3.5 text-xs leading-5 text-sky-900">This adds MatMove to your Home Screen for quick access. It does not require an App Store download.</div>
    </article>
   </div>
  </section>

  <PublicHomepagePosts/>


  <section data-mm-reveal className="mm-landing-reveal mm-landing-reveal-2 border-y border-slate-200 bg-white py-16 sm:py-20">
   <div className="mx-auto max-w-7xl px-5 sm:px-8"><div className="mb-9 max-w-2xl"><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-700">One platform, many ways to move</p><h2 className="font-display mt-3 text-3xl font-black tracking-tight sm:text-4xl">More than a ride. A whole city connected.</h2><p className="mt-3 leading-7 text-slate-500">Start with what you need today. Your MatMove account brings your services and activity together.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{services.map((service,i)=>{const Icon=service.icon;return <div key={service.name} className="group rounded-3xl border border-slate-200 bg-[#fbfdfc] p-5 transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lg"><div className="flex h-16 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-50 via-white to-sky-50">{service.illustration?<img src={service.illustration} alt="" className="h-14 w-[4.5rem] object-contain drop-shadow-sm"/>:<Icon size={25} strokeWidth={1.9} className="text-emerald-800"/>}</div><h3 className="mt-4 text-lg font-extrabold">{service.name}</h3><p className="mt-1 text-sm text-slate-500">{service.detail}</p></div>})}</div>
    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#eaf4f1] p-6"><div><h3 className="text-xl font-black">Ready to move with MatMove?</h3><p className="mt-1 text-sm text-slate-600">Create your account and choose the services that fit you.</p></div><button onClick={()=>navigate('/signup')} className="min-h-12 rounded-xl bg-[#0f9f75] px-5 font-bold text-white">Get started <ArrowRight className="ml-1 inline" size={17}/></button></div>
   </div>
  </section>
  <footer data-mm-reveal className="mm-geo-footer"><div><img src="/logo.jpg" alt="MatMove" className="h-9 w-auto object-contain"/><p className="mt-3 text-xs font-bold uppercase tracking-[.18em] text-[#0f9f75]">Movement Made Easy.</p></div><div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-400"><a href="#district-explorer">Explore Sierra Leone</a><a href="#install-matmove">Download MatMove</a><button type="button" onClick={()=>navigate('/login')}>Sign in</button><button type="button" onClick={()=>navigate('/signup')}>Join MatMove</button></div><p className="w-full border-t border-white/10 pt-4 text-[10px] text-slate-500">© {new Date().getFullYear()} MatMove · Sierra Leone · Movement Made Easy.</p></footer>
  </div>
  <GalaRegistration open={!!selectedCompetitionId} competitionId={selectedCompetitionId} onClose={()=>setSelectedCompetitionId(null)}/>
 </main>;
}
