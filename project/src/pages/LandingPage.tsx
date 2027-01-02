import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Car, ChevronLeft, ChevronRight, Store, Truck, Wallet, Navigation, Sparkles, Trophy, Download, Smartphone, ShieldCheck, Bus, CalendarDays, Briefcase, MapPin, Package, Plane, Users } from 'lucide-react';
import PublicHomepagePosts from '@/components/PublicHomepagePosts';
import GalaRegistration from '@/components/GalaRegistration';
import { supabase } from '@/lib/supabase';
import SierraLeoneMap from '@/components/SierraLeoneMap';
import {MATMOVE_VEHICLE_ASSETS} from '@/components/VehicleArtwork';
import { useAuth, customerPath } from '@/context/AuthContext';
import { customerRideDestination } from '@/services/rideEntryRouting.js';

const journeys=[
 {from:'Freetown',via:'Western Area',to:'Bo',label:'FREETOWN → BO',detail:'Follow a verified road route from the Western Area to Bo.'},
 {from:'Freetown',via:'North',to:'Makeni',label:'FREETOWN → MAKENI',detail:'Follow the northern road connection to Makeni.'},
 {from:'Freetown',via:'Eastern Province',to:'Kenema',label:'FREETOWN → KENEMA',detail:'Explore the road journey east to Kenema.'},
 {from:'Bo',via:'Eastern Province',to:'Kenema',label:'BO → KENEMA',detail:'Explore the regional road link between Bo and Kenema.'},
 {from:'Makeni',via:'Kono District',to:'Koidu',label:'MAKENI → KONO',detail:'Follow the road toward Kono District and Koidu.'}
];

const ANDROID_RELEASE_BUCKET = 'matmove-app-releases';
const ANDROID_RELEASE_PATH = 'android/MatMove.apk';
type LandingInstallPlatform = 'android' | 'ios';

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
 {name:'Rides',detail:'Book a Keke, okada, taxi or van for your journey.',icon:Car,illustration:MATMOVE_VEHICLE_ASSETS.car},
 {name:'Delivery',detail:'Move items across town with a MatMove vehicle.',icon:Truck,illustration:MATMOVE_VEHICLE_ASSETS.van},
 {name:'Shop local',detail:'Discover products and order from local merchants.',icon:Store,illustration:null},
 {name:'Travel to Ghana',detail:'Explore the Freetown–Accra direct bus service.',icon:Bus,illustration:null},
 {name:'Events',detail:'Discover published MatMove events and competitions.',icon:CalendarDays,illustration:null},
 {name:'Concierge',detail:'Explore additional services and request details.',icon:Briefcase,illustration:null},
 {name:'Drive with MatMove',detail:'Register as a driver and earn from trips.',icon:Navigation,illustration:MATMOVE_VEHICLE_ASSETS.bike},
 {name:'Merchant partners',detail:'Create a merchant account and manage orders.',icon:Store,illustration:null}
];

const mobileWelcomeCards=[
 {title:'Rides',detail:'Keke, Bike, Car & Van across Sierra Leone',icon:Car},
 {title:'Delivery',detail:'Fast local parcels & cargo',icon:Truck},
 {title:'Wallet',detail:'One account, SLE & USD',icon:Wallet},
 {title:'Shop & Travel',detail:'Local merchants & Freetown–Accra trips',icon:Store}
];

const vehicleShowcase=[
 {key:'keke' as const,label:'KEKE',category:'City rides',headline:'A familiar way to move around town.',detail:'Explore Keke passenger journeys using MatMove’s existing ride request flow.',src:MATMOVE_VEHICLE_ASSETS.keke,scene:'keke'},
 {key:'bike' as const,label:'BIKE',category:'Motorbike rides',headline:'Make your next journey a lighter ride.',detail:'Choose Bike in the existing ride request flow and review the trip details before confirming.',src:MATMOVE_VEHICLE_ASSETS.bike,scene:'bike'},
 {key:'car' as const,label:'CAR',category:'Passenger rides',headline:'A comfortable ride, arranged in MatMove.',detail:'Request a passenger journey and review the route and fare in the existing booking experience.',src:MATMOVE_VEHICLE_ASSETS.car,scene:'car'},
 {key:'van' as const,label:'VAN',category:'Delivery and logistics',headline:'Move goods with MatMove.',detail:'Open the existing delivery flow to arrange goods movement and review your request.',src:MATMOVE_VEHICLE_ASSETS.van,scene:'van'}
];

export function LandingPage(){
 const navigate=useNavigate();
 const {session}=useAuth();
 const [journey,setJourney]=useState(0);
 const [mobileDeckIndex,setMobileDeckIndex]=useState(0);
 const mobileTouchStart=useRef<number|null>(null);
 const mobileDeckCardRef=useRef<HTMLElement|null>(null);
 const slidesRef=useRef<HTMLDivElement>(null);
 const [activeSlide,setActiveSlide]=useState(0);
 const [activeVehicle,setActiveVehicle]=useState(0);
 const selectedVehicle=vehicleShowcase[activeVehicle];
 const [activeService,setActiveService]=useState<'Rides'|'Delivery'|'Cargo'|'Travel'>('Rides');
 const [selectedCompetitionId,setSelectedCompetitionId]=useState<string|null>(null);
 const [sportsCompetitions,setSportsCompetitions]=useState<PublicCompetition[]>([]);
 const [androidDownloadUrl,setAndroidDownloadUrl]=useState('');
 const [androidReleaseState,setAndroidReleaseState]=useState<'checking'|'ready'|'missing'|'error'>('checking');
 const [installCardPlatforms,setInstallCardPlatforms]=useState<LandingInstallPlatform[]>(['android','ios']);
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
  const refreshInstallCards=async()=>{
   try{
    const {data,error}=await supabase.rpc('matmove_public_landing_install_cards');
    if(error)throw error;
    const platforms=Array.isArray(data)
     ? data.filter((platform:unknown):platform is LandingInstallPlatform=>platform==='android'||platform==='ios')
     : [];
    if(live)setInstallCardPlatforms(platforms);
   }catch{
    // Keep the built-in cards visible if the public visibility setting is temporarily unavailable.
   }
  };
  void refreshInstallCards();
  const timer=window.setInterval(()=>{
   if(document.visibilityState==='visible')void refreshInstallCards();
  },60000);
  const refreshOnFocus=()=>void refreshInstallCards();
  window.addEventListener('focus',refreshOnFocus);
  return()=>{
   live=false;
   window.clearInterval(timer);
   window.removeEventListener('focus',refreshOnFocus);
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
 const changeMobileDeck=(direction:number)=>setMobileDeckIndex(current=>(current+direction+mobileWelcomeCards.length)%mobileWelcomeCards.length);
 const explorePublicSections=()=>{const target=slidesRef.current;if(!target)return;target.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});};
 const change=(step:number)=>setJourney(current=>(current+step+journeys.length)%journeys.length);
 const openVehicleBooking=(vehicle:'keke'|'bike'|'car'|'van')=>{
  try{
   sessionStorage.setItem('matmove:requested-vehicle-type',vehicle);
   if(session){localStorage.removeItem('matmove:requested-vehicle-type');localStorage.removeItem('matmove:post-auth-section');}
   else{localStorage.setItem('matmove:requested-vehicle-type',vehicle);localStorage.setItem('matmove:post-auth-section','ride');}
  }catch{/* The existing booking form still opens with its normal default. */}
  navigate(session ? customerRideDestination(session) : '/login?next=ride');
 };
 const openShop=()=>navigate(session ? customerPath(session) : '/login');
 const slidesCount=7;
 useEffect(()=>{
  const track=slidesRef.current;
  if(!track)return;
  let frame=0;
  const updateActive=()=>{
   if(frame)cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    const next=Math.max(0,Math.min(slidesCount-1,Math.round(track.scrollLeft/Math.max(1,track.clientWidth))));
    setActiveSlide(current=>current===next?current:next);
    frame=0;
   });
  };
  track.addEventListener('scroll',updateActive,{passive:true});
  window.addEventListener('resize',updateActive);
  return()=>{track.removeEventListener('scroll',updateActive);window.removeEventListener('resize',updateActive);if(frame)cancelAnimationFrame(frame);};
 },[]);
 const goToSlide=(index:number)=>{
  const track=slidesRef.current;
  if(!track)return;
  const next=Math.max(0,Math.min(slidesCount-1,index));
  track.scrollTo({left:next*track.clientWidth,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  setActiveSlide(next);
 };
 const goToVehicle=(index:number)=>setActiveVehicle(Math.max(0,Math.min(vehicleShowcase.length-1,index)));
 useEffect(()=>{
  const root=slidesRef.current;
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
  },{root,threshold:0.12});
  targets.forEach(element=>observer.observe(element));
  return()=>observer.disconnect();
 },[]);

 return <main className="mm-landing-motion mm-geospatial-landing relative h-[100dvh] overflow-hidden bg-[#f4fbf8] font-sans text-[#16364b]">
  <section className="mm-mobile-welcome" aria-label="Welcome to MatMove" onPointerMove={event=>{const rect=event.currentTarget.getBoundingClientRect();event.currentTarget.style.setProperty('--mm-glow-x',`${event.clientX-rect.left}px`);event.currentTarget.style.setProperty('--mm-glow-y',`${event.clientY-rect.top}px`);}} onTouchStart={event=>{mobileTouchStart.current=event.touches[0]?.clientX??null;}} onTouchMove={event=>{const start=mobileTouchStart.current;const point=event.touches[0];const card=mobileDeckCardRef.current;if(start===null||!point||!card)return;const delta=point.clientX-start;card.style.transform=`translate3d(${delta*.28}px,0,0) rotate(${delta*.018}deg)`;}} onTouchEnd={event=>{const start=mobileTouchStart.current;const end=event.changedTouches[0]?.clientX;mobileTouchStart.current=null;const card=mobileDeckCardRef.current;if(card)card.style.transform="translate3d(0,0,0) rotate(0deg)";if(start===null||end===undefined)return;const delta=end-start;if(Math.abs(delta)>38)changeMobileDeck(delta<0?1:-1);}}>
   <div className="mm-mobile-welcome-orb mm-mobile-welcome-orb-one" aria-hidden="true"/><div className="mm-mobile-welcome-orb mm-mobile-welcome-orb-two" aria-hidden="true"/>
   <header className="mm-mobile-welcome-top"><img src="/logo.jpg" alt="MatMove"/><p>Movement Made Easy.</p></header>
   <div className="mm-mobile-welcome-center">
    <p className="mm-mobile-welcome-kicker">MOVE SMARTER WITH MATMOVE</p>
    <div className="mm-mobile-glass-deck" aria-live="polite" aria-label="MatMove services">
     <div className="mm-mobile-glass-layer mm-mobile-glass-layer-back-two" aria-hidden="true"/><div className="mm-mobile-glass-layer mm-mobile-glass-layer-back-one" aria-hidden="true"/>
     {mobileWelcomeCards.map((card,index)=>{if(index!==mobileDeckIndex)return null;const Icon=card.icon;return <article key={card.title} ref={mobileDeckCardRef} className="mm-mobile-glass-card"><div className="mm-mobile-glass-card-top"><span>MATMOVE SERVICES</span><span>{String(index+1).padStart(2,'0')} / 04</span></div><div className="mm-mobile-glass-card-icon"><Icon size={30}/></div><h1>{card.title}</h1><p>{card.detail}</p><div className="mm-mobile-glass-card-footer"><span>Swipe to explore</span><span className="mm-mobile-glass-dots">{mobileWelcomeCards.map((item,i)=><i key={item.title} className={i===index?'is-active':''}/>)}</span></div></article>;})}
    </div>
    <div className="mm-mobile-deck-controls"><button type="button" aria-label="Previous service" onClick={()=>changeMobileDeck(-1)}><ChevronLeft size={18}/></button><button type="button" aria-label="Next service" onClick={()=>changeMobileDeck(1)}><ChevronRight size={18}/></button></div>
   </div>
   <div className="mm-mobile-welcome-bottom"><button type="button" className="mm-mobile-create-account" onClick={()=>navigate('/signup')}>Create Account <ArrowRight size={18}/></button><button type="button" className="mm-mobile-sign-in" onClick={()=>navigate('/login')}>Sign In</button><button type="button" className="mm-mobile-explore-link" onClick={explorePublicSections}>Explore services <ArrowRight size={14}/></button></div>
  </section>
  <nav className="mm-landing-header mm-landing-reveal mm-landing-reveal-1 fixed inset-x-0 top-0 z-50 mx-auto flex min-h-[4.5rem] max-w-none items-center justify-between px-5 py-3 sm:px-8">
   <a href="/" className="mm-landing-brand flex items-center gap-3" aria-label="MatMove home"><img src="/logo.jpg" alt="MatMove" className="mm-landing-logo h-12 w-auto object-contain"/><span className="hidden text-xs font-bold uppercase tracking-[.2em] text-emerald-800 sm:block">MOVEMENT MADE EASY.</span></a>
   <div className="mm-landing-actions flex items-center gap-2"><button type="button" onClick={()=>navigate('/careers')} className="min-h-11 rounded-xl px-3 text-sm font-bold text-sky-800 hover:bg-sky-50">Careers</button><button onClick={()=>navigate('/login')} className="min-h-11 rounded-xl px-4 text-sm font-bold text-emerald-800 hover:bg-white">Log in</button><button onClick={()=>navigate('/signup')} className="min-h-11 rounded-xl bg-[#087b5a] px-5 text-sm font-bold text-white shadow-lg shadow-blue-900/15 hover:bg-[#06694d]">Get started <ArrowRight className="ml-1 inline" size={16}/></button></div>
  </nav>

  <div id="mm-public-services-content" ref={slidesRef} className="mm-landing-slides" role="region" aria-roledescription="carousel" aria-label="Explore seven MatMove landing slides" tabIndex={0}
   onKeyDown={event=>{if(event.target!==event.currentTarget)return;if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();goToSlide(activeSlide+(event.key==='ArrowRight'?1:-1));}}}>

   <section className="mm-landing-slide mm-landing-slide-map" data-mm-reveal aria-labelledby="mm-landing-welcome-title">
    <div className="mm-geo-hero mm-landing-hero-section mx-auto grid max-w-[1500px] items-center gap-7 px-5 sm:px-8 lg:grid-cols-[.82fr_1.18fr] lg:gap-10 lg:px-10" onMouseMove={event=>{const rect=event.currentTarget.getBoundingClientRect();event.currentTarget.style.setProperty("--mm-spotlight-x",`${event.clientX-rect.left}px`);event.currentTarget.style.setProperty("--mm-spotlight-y",`${event.clientY-rect.top}px`);}} onMouseLeave={event=>{event.currentTarget.style.setProperty("--mm-spotlight-x","50%");event.currentTarget.style.setProperty("--mm-spotlight-y","50%");}}>
     <div className="mm-geo-hero-copy relative z-10">
      <p className="mm-geo-hero-badge mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-white px-3 py-2 text-[10px] font-black uppercase tracking-[.19em] text-[#0f9f75]"><span className="h-1.5 w-1.5 rounded-full bg-[#0f9f75] shadow-[0_0_12px_#0f9f75]"/>Movement Made Easy.</p>
      <h1 id="mm-landing-welcome-title" className="max-w-2xl text-4xl font-black leading-[1.02] tracking-[-.055em] text-[#16364b] sm:text-5xl xl:text-[4.2rem]">Move Across Sierra Leone. <span className="text-[#0f9f75]">Everything Made Easy.</span></h1>
      <p className="mt-5 max-w-xl text-base leading-7 text-[#526c7e] sm:text-lg">Your trusted platform for transportation, delivery, logistics and travel services.</p>
      <div className="mt-6 flex flex-wrap gap-3">
       <button type="button" onClick={()=>openVehicleBooking('car')} className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-[#0f9f75] px-6 text-sm font-black text-white shadow-[0_10px_32px_rgba(15,159,117,.18)] transition hover:-translate-y-0.5 hover:bg-[#087b5a]">Book a Ride <ArrowUpRight size={18}/></button>
       <button type="button" onClick={()=>goToSlide(1)} className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-white px-6 text-sm font-bold text-[#176184] shadow-[0_8px_24px_rgba(24,86,110,.08)] transition hover:bg-[#eaf8f3]">Explore vehicles <ChevronRight size={17} className="text-[#1599c8]"/></button>
      </div>
      <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[10px] font-bold uppercase tracking-[.12em] text-[#6a8393]"><span>People</span><span className="text-[#0f9f75]">·</span><span>Business</span><span className="text-[#0f9f75]">·</span><span>Movement</span></div>
     </div>
     <div id="district-explorer" className="mm-geo-map-panel relative min-w-0">
      <div className="mm-geo-map-topline flex flex-wrap items-end justify-between gap-3 px-1 pb-2">
       <div><p className="text-[9px] font-black uppercase tracking-[.2em] text-[#0f9f75]">Explore the country</p><h2 className="mt-1 text-lg font-extrabold text-[#16364b] sm:text-xl">One map. Sixteen districts. More ways to move.</h2></div>
       <span className="rounded-full border border-white bg-white px-3 py-1.5 text-[9px] font-bold uppercase tracking-[.12em] text-[#617d8f]">Official district geography</span>
      </div>
      <div className="mm-geo-service-select mb-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Choose a MatMove service to explore">
       {([{name:'Rides' as const,icon:Car,desc:'Passenger journeys'},{name:'Delivery' as const,icon:Truck,desc:'Local deliveries'},{name:'Cargo' as const,icon:Package,desc:'Goods movement'},{name:'Travel' as const,icon:Plane,desc:'Long-distance trips'}]).map(service=>{const Icon=service.icon;const active=activeService===service.name;return <button key={service.name} type="button" aria-pressed={active} onClick={()=>setActiveService(service.name)} className={active?'mm-geo-service-card is-active':'mm-geo-service-card'}><span className="flex items-center gap-2"><Icon size={17}/><strong>{service.name}</strong></span><small>{service.desc}</small></button>;})}
      </div>
      <div className="mm-geo-map-shell rounded-[1.5rem] border border-white bg-white p-2.5 shadow-[0_30px_70px_rgba(30,85,98,.12)] sm:p-3">
       <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1"><div className="mm-geo-map-status-label flex items-center gap-2 text-[10px] font-bold text-[#526c7e]"><span className="h-2 w-2 rounded-full bg-[#0f9f75]"/>{activeService} exploration</div><span className="mm-geo-map-district-prompt text-[9px] font-semibold uppercase tracking-[.12em] text-[#7b929f]">Select a district or town</span></div>
       <SierraLeoneMap routeIndex={journey} activeService={activeService} playing compact lockViewport heightClassName="h-[240px] sm:h-[350px] lg:h-[410px]"/>
       <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white bg-[#f4faf8] px-3 py-2">
        <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[.15em] text-[#0f9f75]">{item.label}</p><p className="truncate text-sm font-extrabold text-[#24465b]">{item.from} <span className="text-[#0f9f75]">→</span> {item.to}</p><p className="text-[10px] leading-4 text-[#617d8f]">{item.detail}</p></div>
        <div className="flex shrink-0 gap-2"><button type="button" onClick={()=>change(-1)} aria-label="Previous verified road route" className="flex h-10 w-10 items-center justify-center rounded-lg border border-white bg-white text-[#087b5a]"><ChevronLeft size={19}/></button><button type="button" onClick={()=>change(1)} aria-label="Next verified road route" className="flex h-10 w-10 items-center justify-center rounded-lg border border-white bg-white text-[#087b5a]"><ChevronRight size={19}/></button></div>
       </div>
      </div>
      <p className="mt-1 text-[9px] leading-4 text-[#718a99]">Route animation is a visual preview, not live driver tracking.</p>
     </div>
    </div>
   </section>

   <section className="mm-landing-slide mm-landing-slide-rides" data-mm-reveal aria-labelledby="mm-landing-rides-title">
    <div className="mm-vehicle-showcase">
     <div className="mm-vehicle-showcase-heading">
      <div><p className="mm-vehicle-kicker">Rides across Sierra Leone</p><h2 id="mm-landing-rides-title">Choose your ride.</h2><p>Explore Keke, Bike, Car and Van. Select a vehicle to start the existing MatMove ride or delivery request.</p></div>
      <div className="mm-vehicle-scene-controls"><span className="mm-vehicle-scene-count">{String(activeVehicle+1).padStart(2,'0')} <span>/ 04</span></span><button type="button" aria-label="Previous vehicle" disabled={activeVehicle===0} onClick={()=>goToVehicle(activeVehicle-1)}><ChevronLeft size={18}/></button><button type="button" aria-label="Next vehicle" disabled={activeVehicle>=vehicleShowcase.length-1} onClick={()=>goToVehicle(activeVehicle+1)}><ChevronRight size={18}/></button></div>
     </div>
     <div className="mm-vehicle-choice-tabs" role="group" aria-label="Choose a ride vehicle">{vehicleShowcase.map((vehicle,index)=><button key={vehicle.key} type="button" aria-pressed={activeVehicle===index} onClick={()=>goToVehicle(index)} className={activeVehicle===index?'is-active':''}>{vehicle.label}</button>)}</div>
     <article className={'mm-vehicle-scene mm-vehicle-scene-' + selectedVehicle.scene}>
      <div className="mm-vehicle-scene-copy"><p className="mm-vehicle-scene-category">{selectedVehicle.category}</p><h3>{selectedVehicle.headline}</h3><p className="mm-vehicle-scene-description">{selectedVehicle.detail}</p><div className="mm-vehicle-service-note"><span className="mm-vehicle-note-mark"/><span>Connected to the existing MatMove booking experience</span></div><button type="button" onClick={()=>openVehicleBooking(selectedVehicle.key)} className="mm-vehicle-book-button">Book {selectedVehicle.label}<ArrowUpRight size={18}/></button></div>
      <div className="mm-vehicle-environment" aria-hidden="true"><div className="mm-vehicle-horizon"><span/><span/><span/><span/><span/></div><div className="mm-vehicle-orbit mm-vehicle-orbit-one"/><div className="mm-vehicle-orbit mm-vehicle-orbit-two"/><div className="mm-vehicle-road"><span className="mm-vehicle-road-markings"/></div><img src={selectedVehicle.src} alt="" className={'mm-vehicle-artwork mm-vehicle-artwork-' + selectedVehicle.key}/><span className="mm-vehicle-environment-label">MATMOVE · MOVEMENT MADE EASY</span></div>
     </article>
     <p className="mm-vehicle-swipe-cue">Select a vehicle or use the arrows, then open its MatMove booking flow.</p>
    </div>
   </section>

   <section className="mm-landing-slide mm-landing-slide-delivery" data-mm-reveal aria-labelledby="mm-landing-delivery-title">
    <div className="mm-feature-slide-wrap">
     <div className="mm-feature-slide-heading"><p className="mm-vehicle-kicker">Delivery & Cargo</p><h2 id="mm-landing-delivery-title">Move more than people.</h2><p>Use MatMove’s existing Van and Delivery request to move goods, parcels and cargo across town.</p></div>
     <div className="mm-delivery-feature">
      <div className="mm-delivery-copy"><p className="mm-vehicle-scene-category">Goods movement</p><h3>One request for your next delivery.</h3><p>Choose pickup and destination, review your delivery details, and follow the request in MatMove.</p><ul><li>Local delivery and parcels</li><li>Van trips for larger goods</li><li>Pickup and destination routing</li></ul><button type="button" onClick={()=>openVehicleBooking('van')} className="mm-vehicle-book-button">Open Delivery <ArrowUpRight size={18}/></button></div>
      <div className="mm-delivery-art"><img src={MATMOVE_VEHICLE_ASSETS.van} alt="Van delivery vehicle"/></div>
     </div>
     <div className="mm-how-steps"><div><span>01</span><b>Choose Delivery</b><small>Select the service in MatMove.</small></div><div><span>02</span><b>Set locations</b><small>Add pickup and drop-off details.</small></div><div><span>03</span><b>Confirm request</b><small>Review the trip before confirming.</small></div></div>
     <div className="mm-landing-popular-routes"><div><p>How MatMove works</p><h3>Popular destinations</h3></div><div className="mm-landing-route-chips">{[{label:'Freetown → Bo',route:0},{label:'Freetown → Makeni',route:1},{label:'Freetown → Kenema',route:2},{label:'Makeni → Kono',route:4}].map(place=><button key={place.label} type="button" onClick={()=>{setJourney(place.route);setActiveService('Rides');goToSlide(0);}}>{place.label}<ArrowUpRight size={13}/></button>)}</div></div>
    </div>
   </section>

   <section className="mm-landing-slide mm-landing-slide-shop" data-mm-reveal aria-labelledby="mm-landing-shop-title">
    <div className="mm-feature-slide-wrap">
     <div className="mm-feature-slide-heading"><p className="mm-vehicle-kicker">Shop & Businesses</p><h2 id="mm-landing-shop-title">Local products. Direct connections.</h2><p>Discover products from MatMove merchants, place orders and contact the seller directly from each listing on WhatsApp.</p></div>
     <div className="mm-shop-business-grid">
      <article className="mm-shop-business-card"><div className="mm-shop-business-art"><Store size={54}/><span>MATMOVE MARKETPLACE</span></div><p className="mm-vehicle-scene-category">Shop local</p><h3>Discover products listed by local merchants.</h3><p>Browse product photos and prices, add products to your cart, order and chat with the merchant on WhatsApp.</p><button type="button" onClick={openShop} className="mm-vehicle-book-button">Explore Shop <ArrowUpRight size={18}/></button></article>
      <article className="mm-shop-business-card"><div className="mm-shop-business-art mm-shop-business-art-blue"><Package size={54}/><span>BUSINESS TOOLS</span></div><p className="mm-vehicle-scene-category">Merchant partners</p><h3>Bring your business to MatMove.</h3><p>List products, manage orders and set the WhatsApp number customers use to contact your business.</p><button type="button" onClick={()=>navigate('/signup')} className="mm-shop-secondary-button">Become a Merchant <ArrowUpRight size={18}/></button></article>
     </div>
    </div>
   </section>

   <section className="mm-landing-slide mm-landing-slide-wallet" data-mm-reveal aria-labelledby="mm-landing-wallet-title">
    <div className="mm-feature-slide-wrap">
     <div className="mm-feature-slide-heading"><p className="mm-vehicle-kicker">MatMove Wallet</p><h2 id="mm-landing-wallet-title">One account. Two currencies.</h2><p>Keep track of your money with MatMove SLE and USD wallets. Your balance, transfers and payment details stay inside your signed-in account.</p></div>
     <div className="mm-wallet-presentation"><article className="mm-wallet-presentation-card mm-wallet-presentation-sle"><div className="mm-wallet-presentation-brand"><img src="/logo.jpg" alt="MatMove"/>MATMOVE</div><p>Leone wallet</p><strong>SLE</strong><span>Local payments and transfers</span></article><article className="mm-wallet-presentation-card mm-wallet-presentation-usd"><div className="mm-wallet-presentation-brand"><img src="/logo.jpg" alt="MatMove"/>MATMOVE</div><p>US dollar wallet</p><strong>USD</strong><span>International currency support</span></article></div>
     <div className="mm-wallet-presentation-note"><ShieldCheck size={21}/><p>Balances and Wallet IDs are only shown after you sign in. MatMove protects wallet actions through its existing verified payment services.</p></div>
     <button type="button" onClick={()=>navigate('/login')} className="mm-vehicle-book-button">Sign in to your Wallet <ArrowUpRight size={18}/></button>
    </div>
   </section>

   <section className="mm-landing-slide mm-landing-slide-discover" data-mm-reveal aria-labelledby="mm-landing-discover-title">
    <div className="mm-feature-slide-wrap mm-discover-slide">
     <div className="mm-feature-slide-heading"><p className="mm-vehicle-kicker">Explore more with MatMove</p><h2 id="mm-landing-discover-title">Travel, events and local updates.</h2><p>From Freetown–Accra travel to MatMove events and concierge services, discover more ways to connect.</p></div>
     <div className="mm-discover-services">{services.filter(service=>['Travel to Ghana','Events','Concierge'].includes(service.name)).map(service=>{const Icon=service.icon;return <article key={service.name}><span><Icon size={22}/></span><h3>{service.name}</h3><p>{service.detail}</p></article>;})}</div>
     {sportsCompetitions.length>0&&<div className="mm-live-competitions"><div><p className="mm-vehicle-kicker">Published by MatMove Sports</p><h3>Current competitions</h3></div><div className="mm-live-competition-list">{sportsCompetitions.map((competition)=><article key={competition.id}><div><b>{competition.name}</b><small>{competition.game_name} · {competition.registration_open?'Registration open':competition.status==='in_progress'?'In progress':'Details available'}</small></div><button type="button" onClick={()=>setSelectedCompetitionId(competition.id)}>{competition.registration_open?'Apply':'View'}</button></article>)}</div></div>}
     <div className="mm-public-updates-slide"><PublicHomepagePosts/></div>
     <div className="mm-feature-slide-footer"><span>Explore Sierra Leone</span><span>·</span><span>Connect with local services</span><span>·</span><span>Move with MatMove</span></div>
    </div>
   </section>

   <section className="mm-landing-slide mm-landing-slide-join" data-mm-reveal aria-labelledby="mm-landing-join-title">
    <div className="mm-feature-slide-wrap mm-join-slide">
     <div className="mm-feature-slide-heading"><p className="mm-vehicle-kicker">Join MatMove</p><h2 id="mm-landing-join-title">Your next move starts here.</h2><p>Create your MatMove account, then choose the services you need.</p></div>
     <div className="mm-join-actions"><button type="button" onClick={()=>navigate('/signup')} className="mm-vehicle-book-button">Create Account <ArrowUpRight size={18}/></button><button type="button" onClick={()=>navigate('/signup')} className="mm-shop-secondary-button">Become a Driver <ArrowUpRight size={15}/></button><button type="button" onClick={()=>navigate('/login')} className="mm-shop-secondary-button">Already a member? Sign in</button></div>
     {installCardPlatforms.length>0&&<div id="install-matmove" className={installCardPlatforms.length===1?'mm-install-cards is-single':'mm-install-cards'}>
      {installCardPlatforms.includes('android')&&<article className="mm-install-card"><div className="mm-install-card-heading"><span><Smartphone size={20}/></span><div><small>ANDROID</small><h3>Install MatMove</h3></div></div><p>Download the official MatMove APK directly to your phone, open it, and follow Android's installation prompt. If Android asks, allow your browser or Files app to install this app, then return to the installer.</p>{androidDownloadUrl?<a href={androidDownloadUrl} download="MatMove.apk" className="mm-install-link"><Download size={16}/>Install MatMove for Android</a>:<p role="status" className="mm-install-wait">{androidReleaseState==='checking'?'Checking official Android release…':androidReleaseState==='error'?'Android release is temporarily unavailable.':'Android installer is being prepared.'}</p>}<small>Only install the APK from MatMove’s official download link. Keep Play Protect enabled.</small></article>}
      {installCardPlatforms.includes('ios')&&<article className="mm-install-card mm-install-card-ios"><div className="mm-install-card-heading"><span><Smartphone size={20}/></span><div><small>IPHONE / IPAD</small><h3>Add to Home Screen</h3></div></div><p>Open <b>Safari</b> or <b>Chrome</b> on your iPhone and visit <a href="https://matmove.space">matmove.space</a>, then Add MatMove to your Home Screen.</p><ol><li>Tap the Share button.</li><li>Choose Add to Home Screen.</li><li>Tap Add to finish.</li></ol><small>This creates a MatMove icon without an App Store download.</small></article>}
     </div>}
     <footer className="mm-landing-footer"><img src="/logo.jpg" alt="MatMove"/><span>Movement Made Easy · Sierra Leone</span><span>© {new Date().getFullYear()} MatMove</span></footer>
    </div>
   </section>
  </div>

  <div className="mm-landing-slide-controls" role="group" aria-label="Landing slide navigation">
   <button type="button" aria-label="Previous slide" disabled={activeSlide===0} onClick={()=>goToSlide(activeSlide-1)}><ChevronLeft size={18}/></button>
   <div className="mm-landing-slide-dots">{Array.from({length:slidesCount},(_,index)=><button key={index} type="button" aria-label={'Go to slide ' + (index+1)} aria-current={activeSlide===index?'step':undefined} onClick={()=>goToSlide(index)} className={activeSlide===index?'is-active':''}/>)}</div>
   <span className="mm-landing-slide-count">{activeSlide+1} / {slidesCount}</span>
   <button type="button" aria-label="Next slide" disabled={activeSlide===slidesCount-1} onClick={()=>goToSlide(activeSlide+1)}><ChevronRight size={18}/></button>
  </div>
  <GalaRegistration open={!!selectedCompetitionId} competitionId={selectedCompetitionId} onClose={()=>setSelectedCompetitionId(null)}/>
 </main>;
}
