import { useState } from 'react';
import { ArrowUpRight, Car, Package, Pause, Play, Share2, Store } from 'lucide-react';
import SierraLeoneMap from '@/components/SierraLeoneMap';

type RouteKey = 'ride' | 'food' | 'package';
type Props = {
  role: string;
  onNavigate: (section: 'ride' | 'account' | 'services' | 'trips' | 'shop' | 'inventory') => void;
};

const routeIndex: Record<RouteKey, number> = { ride: 0, food: 1, package: 2 };

export default function CustomerHomeMap({ role, onNavigate }: Props) {
  const [activeRoute, setActiveRoute] = useState<RouteKey>('ride');
  const [isPlaying, setIsPlaying] = useState(true);
  const [shareNotice, setShareNotice] = useState('');
  const index = routeIndex[activeRoute];
  const driver = role === 'driver';
  const merchant = role === 'merchant';
  const openMap = () => onNavigate(driver || !merchant ? 'ride' : 'services');
  const shareRoute = async () => {
    const labels: Record<RouteKey, string> = {
      ride: 'Freetown to Waterloo',
      food: 'Bo to Kenema',
      package: 'Makeni to Port Loko',
    };
    const message = 'MatMove illustrative road route: ' + labels[activeRoute] + '. This preview does not represent live tracking or confirmed service coverage.';
    try {
      if (navigator.share) await navigator.share({ title: 'MatMove route preview', text: message });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        setShareNotice('Route details copied.');
      } else setShareNotice('Sharing is not available on this device.');
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') setShareNotice('Could not share this route.');
    }
  };

  return (
    <section aria-labelledby="customer-home-map-title" className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pb-3 pt-5 sm:px-6">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[.18em] text-emerald-700">MatMove · Sierra Leone</p>
          <h2 id="customer-home-map-title" className="mt-1 text-xl font-black tracking-tight text-slate-950 sm:text-2xl">Move across the country.</h2>
          <p className="mt-1 text-sm text-slate-500">Select a town to preview a road route, then open MatMove to plan a real journey.</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          Geographic route preview
        </span>
      </div>
      <div className="mx-3 sm:mx-5">
        <SierraLeoneMap routeIndex={index} playing={isPlaying} heightClassName="h-[240px] sm:h-[310px]" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-5 pt-4 sm:px-6">
        <div className="flex flex-wrap gap-2" aria-label="Choose a route preview">
          {([
            ['ride', Car, 'Ride'],
            ['food', Store, 'Food'],
            ['package', Package, 'Package'],
          ] as const).map(([key, Icon, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={activeRoute === key}
              onClick={() => setActiveRoute(key)}
              className={activeRoute === key
                ? 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-700 bg-emerald-700 px-3 text-sm font-bold text-white shadow-sm transition'
                : 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-600 transition hover:border-emerald-300'}
            >
              <Icon size={15} />{label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-slate-500 sm:inline">Illustrative, road-based movement only</span>
          <button type="button" onClick={() => setIsPlaying((value) => !value)} aria-pressed={isPlaying} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 transition hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2">
            {isPlaying ? <Pause size={15} /> : <Play size={15} />} {isPlaying ? 'Pause vehicle' : 'Move vehicle'}
          </button>
          <button type="button" onClick={() => void shareRoute()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 transition hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2">
            <Share2 size={15} /> Share route
          </button>
          <button type="button" onClick={openMap} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0b2236] px-4 text-sm font-bold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2">
            {driver ? 'Open driver radar' : merchant ? 'Open services' : 'Open ride map'} <ArrowUpRight size={16} />
          </button>
        </div>
        {shareNotice && <p role="status" className="w-full text-xs font-semibold text-emerald-700">{shareNotice}</p>}
      </div>
    </section>
  );
}
