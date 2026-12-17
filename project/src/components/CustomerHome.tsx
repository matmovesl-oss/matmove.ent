import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,ChevronLeft,ChevronRight,Car,MapPin,Wallet,Store,ShoppingBag,Package,Utensils,KeyRound,Navigation,Sparkles,Plus,X} from 'lucide-react';
import CustomerHomePosts from '@/components/CustomerHomePosts';
import VehicleArtwork from '@/components/VehicleArtwork';

type Props={profile:any;onNavigate:(section:'ride'|'delivery'|'account'|'services'|'trips'|'shop'|'inventory')=>void};

const customerServices=[
 {label:'Ride',detail:'Book a Keke, bike or car',icon:Car,illustration:'/matmove-car.svg',accent:'bg-emerald-50 text-emerald-700'},
 {label:'Food',detail:'Order from local vendors',icon:Utensils,illustration:null,accent:'bg-sky-50 text-sky-700'},
 {label:'Package',detail:'Send a parcel across town',icon:Package,illustration:null,accent:'bg-blue-50 text-blue-700'},
 {label:'Rental',detail:'Find a vehicle for longer',icon:KeyRound,illustration:'/matmove-van.svg',accent:'bg-emerald-50 text-emerald-700'},
];
const driverServices=[
 {label:'Driver radar',detail:'Go online and view requests',icon:Navigation,illustration:'/matmove-bike.svg',accent:'bg-emerald-50 text-emerald-700'},
 {label:'My trips',detail:'Review your recent journeys',icon:Car,illustration:'/matmove-car.svg',accent:'bg-sky-50 text-sky-700'},
 {label:'Earnings',detail:'See your wallet and payouts',icon:Wallet,illustration:null,accent:'bg-amber-50 text-amber-700'},

];
const merchantServices=[
 {label:'Ride',detail:'Request a Keke, bike or car',icon:Car,illustration:'/matmove-car.svg',accent:'bg-sky-50 text-sky-700'},
 {label:'My shop',detail:'Manage products and orders',icon:Store,illustration:null,accent:'bg-emerald-50 text-emerald-700'},
 {label:'Orders',detail:'Keep up with customer orders',icon:ShoppingBag,illustration:null,accent:'bg-sky-50 text-sky-700'},
 {label:'Earnings',detail:'View your business wallet',icon:Wallet,illustration:null,accent:'bg-blue-50 text-blue-700'},
 {label:'Explore businesses',detail:'Discover other MatMove merchants',icon:Store,illustration:null,accent:'bg-violet-50 text-violet-700'},
 {label:'Promote business',detail:'Reach more MatMove customers',icon:Sparkles,illustration:null,accent:'bg-violet-50 text-violet-700'},
]; 
const homeVehicleScenes=[
 {key:'car',label:'Car',detail:'Comfortable passenger journeys.',short:'Comfort rides'},
 {key:'bike',label:'Bike',detail:'A quick option for solo journeys.',short:'Quick solo rides'},
 {key:'keke',label:'Keke',detail:'A convenient choice for city journeys.',short:'City journeys'},
 {key:'van',label:'Van',detail:'Explore delivery and goods movement.',short:'Delivery & groups'},
] as const;

export default function CustomerHome({profile,onNavigate}:Props){
 const role=String(profile?.role||'rider'),driver=role==='driver',merchant=role==='merchant';
 const name=String(profile?.first_name||profile?.full_name||profile?.business_name||'there').trim().split(/\\s+/)[0];
 const services=driver?driverServices:merchant?merchantServices:customerServices;
 const slideTrackRef=useRef<HTMLDivElement>(null);
 const [activeSlide,setActiveSlide]=useState(0);
 const [activeVehicle,setActiveVehicle]=useState(0);
 const [vehiclePickerOpen,setVehiclePickerOpen]=useState(false);
 const selectedVehicle=homeVehicleScenes[activeVehicle];
 const openRide=()=>onNavigate('ride');
 const bookVehicle=(vehicle:'keke'|'bike'|'car'|'van')=>{
  try{sessionStorage.setItem('matmove:requested-vehicle-type',vehicle);}catch{/* Ride booking remains available without session storage. */}
  onNavigate(merchant ? 'ride' : vehicle==='van' ? 'delivery' : 'ride');
 };
 useEffect(()=>{
  const track=slideTrackRef.current;
  if(!track)return;
  const update=()=>setActiveSlide(Math.max(0,Math.min(3,Math.round(track.scrollLeft/Math.max(1,track.clientWidth)))));
  track.addEventListener('scroll',update,{passive:true});
  return()=>track.removeEventListener('scroll',update);
 },[]);
 useEffect(()=>{
  if(!vehiclePickerOpen)return;
  const htmlOverflow=document.documentElement.style.overflow;
  const bodyOverflow=document.body.style.overflow;
  const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape')setVehiclePickerOpen(false);};
  document.documentElement.style.overflow='hidden';
  document.body.style.overflow='hidden';
  document.addEventListener('keydown',closeOnEscape);
  return()=>{
   document.documentElement.style.overflow=htmlOverflow;
   document.body.style.overflow=bodyOverflow;
   document.removeEventListener('keydown',closeOnEscape);
  };
 },[vehiclePickerOpen]);
 const goToSlide=(index:number)=>{
  const track=slideTrackRef.current;
  if(!track)return;
  const next=Math.max(0,Math.min(3,index));
  track.scrollTo({left:next*track.clientWidth,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  setActiveSlide(next);
 };
 return <main className="mm-portal-morph mm-home-carousel mx-auto relative h-full min-h-0 max-w-6xl overflow-hidden px-4 pb-2 pt-3 sm:px-6" aria-label="Swipe through your MatMove dashboard">
  <div className="mm-home-topbar">
   <div className="mm-home-swipe-hint inline-flex w-fit items-center gap-2 rounded-full border border-emerald-100 bg-white/90 px-3 py-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-emerald-800 shadow-sm"><span>Swipe or tap to explore</span><ChevronRight size={15} className="mm-home-swipe-arrow"/><span className="text-slate-600">More inside</span></div>
   <nav className="mm-home-pagination" aria-label="Home dashboard panels">
    <button type="button" aria-label="Previous Home panel" disabled={activeSlide===0} onClick={()=>goToSlide(activeSlide-1)}><ChevronLeft size={16}/></button>
    <div className="mm-home-pagination-dots">{Array.from({length:4},(_,index)=><button key={index} type="button" aria-label={`Go to Home panel ${index+1}`} aria-current={activeSlide===index?"step":undefined} onClick={()=>goToSlide(index)} className={activeSlide===index?"is-active":""}/>)}</div>
    <span>{activeSlide+1}/4</span>
    <button type="button" aria-label="Next Home panel" disabled={activeSlide===3} onClick={()=>goToSlide(activeSlide+1)}><ChevronRight size={16}/></button>
   </nav>
  </div>
  <div ref={slideTrackRef} className="mm-home-slides">
  <section data-slide-index="0" className={`mm-home-slide mm-home-overview ${merchant?'mm-home-merchant':''} ${activeSlide===0?"is-active":""}`}>
  <header className="flex items-center justify-between gap-3">
   <div>{!merchant && <p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-700">{driver?'Driver space':'Your MatMove'}</p>}<h1 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Hello, {name}.</h1><p className="mt-1 text-sm text-slate-600">{driver?'Your next earning journey starts here.':merchant?'Book a ride or manage your business today.':'Where will today take you?'}</p></div>
   <button type="button" onClick={()=>onNavigate('account')} aria-label="Open account and wallet" className="mm-glass-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-slate-700 shadow-sm"><Wallet size={21}/></button>
  </header>
  <div className="mm-home-swipe-hint inline-flex w-fit items-center gap-2 rounded-full border border-emerald-100 bg-white/90 px-3 py-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-emerald-800 shadow-sm"><span>Swipe or tap to explore</span><ChevronRight size={15} className="mm-home-swipe-arrow"/><span className="text-slate-600">More inside</span></div>

  <section className={`mm-glass-hero relative isolate overflow-hidden rounded-[2rem] p-6 text-white shadow-xl sm:p-9 ${driver ? "mm-home-driver-hero" : ""} ${merchant ? "mm-home-merchant-hero" : ""}`}>
   <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border-[38px] border-emerald-400/20"/>
   <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 right-20 h-72 w-72 rounded-full border-[2px] border-dashed border-white/20"/>
   <div className="relative max-w-xl">
    <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-100"><Sparkles size={13}/> MATMOVE · SIERRA LEONE</span>
    <h2 className="mt-5 text-3xl font-black leading-[1.08] sm:text-4xl">{driver?'Ready to get moving and earn?':merchant?'Your business and your journeys, connected.':'Move smarter. Live better.'}</h2>
    <p className="mt-3 max-w-md text-[15px] leading-6 text-sky-50">{driver?'Go online when you are ready and connect with nearby customers.':merchant?'Request a ride whenever you need one, then switch back to your shop and orders.':'Rides, food, parcels and local services — all in one place.'}</p>
    {(driver || merchant) && <div className="mt-6 flex flex-wrap gap-2">
      {driver && <button type="button" onClick={openRide} className="mm-home-hero-primary"><span className="grid min-w-0 gap-0.5 text-left"><span className="text-[15px] font-extrabold">Open driver radar</span><span className="text-[11px] font-semibold text-white/90">Find nearby ride requests</span></span><ArrowRight size={19}/></button>}
      {merchant && <button type="button" onClick={()=>onNavigate('inventory')} className="mm-home-hero-secondary">Manage your business <Store size={16}/></button>}
    </div>}
   </div>
  </section>
  {!driver && <section className="mm-home-ride-panel" aria-labelledby="mm-home-ride-title">
    <div className="mm-home-ride-heading">
      <div>
        <span className="mm-home-ride-kicker">YOUR RIDE, YOUR WAY</span>
        <h2 id="mm-home-ride-title">Ride</h2>
        <p>Choose a vehicle for your journey.</p>
      </div>
      <span className="mm-home-ride-mark" aria-hidden="true"><Navigation size={18}/></span>
    </div>
    <button type="button" onClick={()=>setVehiclePickerOpen(true)} className="mm-home-vehicle-launcher" aria-label={`Change vehicle type. Current selection: ${selectedVehicle.label}. Open vehicle selector.`}>
      <span className="mm-home-vehicle-launcher-art"><VehicleArtwork type={selectedVehicle.key} variant="compact" animate={false} alt="" /></span>
      <span className="mm-home-vehicle-launcher-copy"><strong>{selectedVehicle.label}</strong><small>Selected vehicle · Tap + to change</small></span>
      <span className="mm-home-vehicle-launcher-action"><span>Change</span><Plus size={19}/></span>
    </button>
    <button type="button" onClick={()=>bookVehicle(selectedVehicle.key)} className="mm-home-plan-ride">
      <span className="mm-home-plan-ride-icon" aria-hidden="true"><Navigation size={22}/></span>
      <span className="mm-home-plan-ride-copy"><strong>Plan Your Ride</strong><small>{selectedVehicle.label} selected · Fast · Safe · Reliable</small></span>
      <ArrowRight size={21} className="mm-home-plan-ride-arrow"/>
    </button>
  </section>}
  </section>

  <section data-slide-index="1" className={`mm-home-slide mm-home-feed ${activeSlide===1?"is-active":""}`}><CustomerHomePosts userId={profile.id}/></section>

  <section data-slide-index="2" className={`mm-home-slide mm-home-services ${activeSlide===2?"is-active":""}`} aria-labelledby="quick-services-title">
   <div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-slate-600">Made for your day</p><h2 id="quick-services-title" className="mt-1 text-xl font-black text-slate-950">Quick access</h2></div><button type="button" onClick={()=>onNavigate('services')} className="inline-flex min-h-10 items-center gap-1 text-sm font-bold text-emerald-700">All services <ArrowRight size={16}/></button></div>
   <div className="mm-home-service-grid grid grid-cols-2 gap-3 lg:grid-cols-4">
    {services.map(item=>{const Icon=item.icon;return <button key={item.label} type="button" onClick={()=>onNavigate(driver?(item.label==='Driver radar'?'ride':item.label==='My trips'?'trips':item.label==='Earnings'?'account':'services'):merchant?(item.label==='Ride'?'ride':item.label==='My shop'||item.label==='Orders'?'inventory':item.label==='Earnings'?'account':'services'):item.label==='Ride'?'ride':item.label==='Food'?'shop':item.label==='Package'?'delivery':'services')} className="mm-glass-tile group min-h-36 rounded-3xl p-4 text-left transition hover:-translate-y-0.5"><span className={`mb-4 flex h-14 w-16 items-center justify-center rounded-2xl ${item.illustration?"bg-gradient-to-br from-emerald-50 to-sky-50":""} ${item.accent}`}>{item.illustration?<img src={item.illustration} alt="" className="h-12 w-14 object-contain"/>:<Icon size={22} strokeWidth={2}/>}</span><span className="block font-bold text-slate-950">{item.label}</span><span className="mt-1 block text-sm leading-5 text-slate-600">{item.detail}</span></button>})}
   </div>
  </section>

  <section data-slide-index="3" className={`mm-home-slide mm-home-tools grid gap-3 sm:grid-cols-2 ${activeSlide===3?"is-active":""}`}>
   <button type="button" onClick={()=>onNavigate('account')} className="mm-glass-tile flex min-h-24 items-center gap-4 rounded-3xl p-4 text-left transition"><span className="rounded-2xl bg-emerald-50 p-3 text-emerald-700"><Wallet size={22}/></span><span className="min-w-0"><b className="block text-slate-950">My wallet</b><small className="text-slate-600">Balances, top-ups and payments</small></span><ArrowRight className="ml-auto shrink-0 text-slate-400"/></button>
   <button type="button" onClick={openRide} className="mm-glass-tile flex min-h-24 items-center gap-4 rounded-3xl p-4 text-left transition"><span className="rounded-2xl bg-sky-50 p-3 text-sky-700"><MapPin size={22}/></span><span className="min-w-0"><b className="block text-slate-950">Manage places</b><small className="text-slate-600">Home, Work and favourite locations</small></span><ArrowRight className="ml-auto shrink-0 text-slate-400"/></button>
  </section>
 </div>
  {!driver && vehiclePickerOpen && createPortal(
   <section className="mm-home-vehicle-picker" role="dialog" aria-modal="true" aria-labelledby="mm-home-vehicle-picker-title">
    <header className="mm-home-vehicle-picker-header">
     <div>
      <span className="mm-home-vehicle-picker-eyebrow">MATMOVE · YOUR RIDE</span>
      <h2 id="mm-home-vehicle-picker-title">Choose a vehicle</h2>
      <p>All options are shown in full. Select one to continue.</p>
     </div>
     <button type="button" onClick={()=>setVehiclePickerOpen(false)} aria-label="Close vehicle selector" className="mm-home-vehicle-picker-close"><X size={21}/></button>
    </header>
    <div className="mm-home-vehicle-picker-grid" role="group" aria-label="Available vehicle types">
     {homeVehicleScenes.map((vehicle,index)=>{
      const active=activeVehicle===index;
      return <button key={vehicle.key} type="button" aria-pressed={active} onClick={()=>{setActiveVehicle(index);setVehiclePickerOpen(false);}} className={active?'mm-home-vehicle-picker-card is-active':'mm-home-vehicle-picker-card'}>
       <VehicleArtwork type={vehicle.key} variant="hero" animate={false} alt={`MatMove ${vehicle.label}`} className="mm-home-vehicle-picker-art"/>
       <span className="mm-home-vehicle-picker-copy"><strong>{vehicle.label}</strong><small>{vehicle.detail}</small></span>
       <span className="mm-home-vehicle-picker-selected">{active?'Selected':'Choose'}</span>
      </button>;
     })}
    </div>
   </section>,
   document.body
  )}
 </main>;
}
