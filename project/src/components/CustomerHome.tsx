import {ArrowRight,Car,MapPin,Wallet,Store,ShoppingBag,Package,Utensils,KeyRound,Navigation,Sparkles} from 'lucide-react';
import CustomerHomePosts from '@/components/CustomerHomePosts';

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

export default function CustomerHome({profile,onNavigate}:Props){
 const role=String(profile?.role||'rider'),driver=role==='driver',merchant=role==='merchant';
 const name=String(profile?.first_name||profile?.full_name||profile?.business_name||'there').trim().split(/\\s+/)[0];
 const services=driver?driverServices:merchant?merchantServices:customerServices;
 const openRide=()=>onNavigate('ride');
 return <main className="mm-portal-morph mm-home-carousel mx-auto h-[calc(100dvh-136px)] max-w-6xl overflow-hidden px-4 pb-2 pt-3 sm:px-6" aria-label="Swipe through your MatMove dashboard"><div className="mm-home-slides">
  <section className="mm-home-slide mm-home-overview">
  <header className="flex items-center justify-between gap-3">
   <div><p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-700">{driver?'Driver space':merchant?'Business space':'Your MatMove'}</p><h1 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Hello, {name}.</h1><p className="mt-1 text-sm text-slate-500">{driver?'Your next earning journey starts here.':merchant?'Book a ride or manage your business today.':'Where will today take you?'}</p></div>
   <button type="button" onClick={()=>onNavigate('account')} aria-label="Open account and wallet" className="mm-glass-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-slate-700 shadow-sm"><Wallet size={21}/></button>
  </header>
  <p className="mm-home-swipe-hint text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Swipe left to explore updates and services <span aria-hidden="true">→</span></p>

  <section className="mm-glass-hero relative isolate overflow-hidden rounded-[2rem] p-6 text-white shadow-xl sm:p-9">
   <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border-[38px] border-emerald-400/10"/>
   <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 right-20 h-72 w-72 rounded-full border-[2px] border-dashed border-white/20"/>
   <div className="relative max-w-xl">
    <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-100"><Sparkles size={13}/> MATMOVE · SIERRA LEONE</span>
    <h2 className="mt-5 text-3xl font-black leading-[1.08] sm:text-4xl">{driver?'Ready to get moving and earn?':merchant?'Your business and your journeys, connected.':'Your city. Your journey. One tap away.'}</h2>
    <p className="mt-3 max-w-md text-sm leading-6 text-slate-300">{driver?'Go online when you are ready and connect with nearby customers.':merchant?'Request a ride whenever you need one, then switch back to your shop and orders.':'Rides, food, parcels and rentals — the everyday services you need in one place.'}</p>
    <div className="mt-6 flex flex-wrap gap-2"><button type="button" onClick={openRide} className="inline-flex min-h-12 items-center gap-3 rounded-2xl bg-white px-5 py-3 font-bold text-slate-950 transition hover:bg-sky-50">{driver?'Open driver radar':merchant?'Request a ride':'Where to?'} <ArrowRight size={18}/></button>{merchant&&<button type="button" onClick={()=>onNavigate('inventory')} className="inline-flex min-h-12 items-center gap-3 rounded-2xl border border-white/25 bg-white/10 px-5 py-3 font-bold text-white transition hover:bg-white/20">Manage my business <Store size={17}/></button>}</div>
   </div>
   <div aria-hidden="true" className="absolute bottom-7 right-8 hidden items-center justify-center rounded-3xl border border-white/15 bg-white/10 p-5 text-emerald-100 sm:flex"><img src="/matmove-car.svg" alt="" className="h-20 w-28 object-contain drop-shadow-[0_12px_14px_rgba(0,0,0,.28)]"/></div>
  </section>
  </section>

  <section className="mm-home-slide mm-home-feed"><CustomerHomePosts userId={profile.id}/></section>

  <section className="mm-home-slide mm-home-services" aria-labelledby="quick-services-title">
   <div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-slate-400">Made for your day</p><h2 id="quick-services-title" className="mt-1 text-xl font-black text-slate-950">Quick access</h2></div><button type="button" onClick={()=>onNavigate('services')} className="inline-flex min-h-10 items-center gap-1 text-sm font-bold text-emerald-700">All services <ArrowRight size={16}/></button></div>
   <div className="mm-home-service-grid grid grid-cols-2 gap-3 lg:grid-cols-4">
    {services.map(item=>{const Icon=item.icon;return <button key={item.label} type="button" onClick={()=>onNavigate(driver?(item.label==='Driver radar'?'ride':item.label==='My trips'?'trips':item.label==='Earnings'?'account':'services'):merchant?(item.label==='Ride'?'ride':item.label==='My shop'||item.label==='Orders'?'inventory':item.label==='Earnings'?'account':'services'):item.label==='Ride'?'ride':item.label==='Food'?'shop':item.label==='Package'?'delivery':'services')} className="mm-glass-tile group min-h-36 rounded-3xl p-4 text-left transition hover:-translate-y-0.5"><span className={`mb-4 flex h-14 w-16 items-center justify-center rounded-2xl ${item.illustration?"bg-gradient-to-br from-emerald-50 to-sky-50":""} ${item.accent}`}>{item.illustration?<img src={item.illustration} alt="" className="h-12 w-14 object-contain"/>:<Icon size={22} strokeWidth={2}/>}</span><span className="block font-bold text-slate-950">{item.label}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{item.detail}</span></button>})}
   </div>
  </section>

  <section className="mm-home-slide mm-home-tools grid gap-3 sm:grid-cols-2">
   <button type="button" onClick={()=>onNavigate('account')} className="mm-glass-tile flex min-h-24 items-center gap-4 rounded-3xl p-4 text-left transition"><span className="rounded-2xl bg-emerald-50 p-3 text-emerald-700"><Wallet size={22}/></span><span className="min-w-0"><b className="block text-slate-950">My wallet</b><small className="text-slate-500">Balances, top-ups and payments</small></span><ArrowRight className="ml-auto shrink-0 text-slate-400"/></button>
   <button type="button" onClick={openRide} className="mm-glass-tile flex min-h-24 items-center gap-4 rounded-3xl p-4 text-left transition"><span className="rounded-2xl bg-sky-50 p-3 text-sky-700"><MapPin size={22}/></span><span className="min-w-0"><b className="block text-slate-950">Manage places</b><small className="text-slate-500">Home, Work and favourite locations</small></span><ArrowRight className="ml-auto shrink-0 text-slate-400"/></button>
  </section>
 </div></main>;
}
