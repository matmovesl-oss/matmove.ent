import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin, MessageCircle, Store } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ProductGallery, catalogMoney } from '@/components/ProductCatalog';

type PublicStorefront = {
  merchant_id: string;
  slug: string;
  display_name: string;
  description: string;
  location_label: string;
  whatsapp_number: string | null;
  delivery_enabled: boolean;
  delivery_radius_km: number | string;
};
type PublicProduct = {
  id: string;
  merchant_id: string;
  name: string;
  price: number | string;
  currency?: string | null;
  description?: string | null;
  image_url?: string | null;
  image_paths?: string[] | null;
  whatsapp_number?: string | null;
  is_available?: boolean;
  deleted_at?: string | null;
  category?: string | null;
  subcategory?: string | null;
  subcategory_other?: string | null;
};

function merchantWhatsApp(phone: string | null | undefined, productName?: string) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!/^[1-9][0-9]{6,14}$/.test(digits)) return '';
  const message = productName
    ? `Hello, I am interested in ${productName}. Is it still available?`
    : 'Hello, I would like to know more about your business.';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export default function MerchantStorefrontPage() {
  const { slug } = useParams<{ slug: string }>();
  const [store, setStore] = useState<PublicStorefront | null>(null);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    if (!slug) {
      setUnavailable(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    setUnavailable(false);
    try {
      const storeResult = await supabase.from('merchant_storefronts')
        .select('merchant_id,slug,display_name,description,location_label,whatsapp_number,delivery_enabled,delivery_radius_km')
        .eq('slug', slug)
        .eq('is_published', true)
        .maybeSingle();
      if (storeResult.error) throw storeResult.error;
      if (!storeResult.data) {
        setStore(null);
        setProducts([]);
        setUnavailable(true);
        return;
      }
      const publicStore = storeResult.data as PublicStorefront;
      setStore(publicStore);
      const productsResult = await supabase.from('products')
        .select('id,merchant_id,name,price,currency,description,image_url,image_paths,whatsapp_number,is_available,deleted_at,category,subcategory,subcategory_other')
        .eq('merchant_id', publicStore.merchant_id)
        .eq('is_available', true)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });
      if (productsResult.error) throw productsResult.error;
      if (!Array.isArray(productsResult.data)) throw new Error('The product catalogue could not be verified.');
      setProducts(productsResult.data as PublicProduct[]);
    } catch (loadError: unknown) {
      const message = loadError instanceof Error
        ? loadError.message
        : typeof loadError === 'object' && loadError !== null && 'message' in loadError && typeof loadError.message === 'string'
          ? loadError.message
          : '';
      setError(message || 'This storefront could not be loaded. Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => { void load(); }, [load]);

  const businessContact = store ? merchantWhatsApp(store.whatsapp_number) : '';
  return (
    <main className="min-h-screen bg-[#f3f8f6] px-3 py-4 text-slate-950 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-5 flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white bg-white/90 px-3 text-xs font-extrabold text-slate-700 shadow-sm">
            <ArrowLeft size={16}/> MatMove
          </Link>
          <span className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-800">Local businesses · MatMove</span>
        </header>
        {loading ? (
          <div className="rounded-3xl border border-white bg-white p-10 text-center text-sm text-slate-500 shadow-sm">Loading storefront…</div>
        ) : error ? (
          <section role="alert" className="rounded-3xl border border-red-100 bg-white p-8 text-center shadow-sm">
            <h1 className="text-lg font-black">We couldn't load this storefront</h1>
            <p className="mt-2 text-sm text-slate-600">{error}</p>
            <button type="button" onClick={() => void load()} className="mt-4 min-h-11 rounded-xl bg-emerald-800 px-5 text-sm font-bold text-white">Try again</button>
          </section>
        ) : unavailable || !store ? (
          <section className="rounded-3xl border border-white bg-white p-10 text-center shadow-sm">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Store size={25}/></span>
            <h1 className="mt-4 text-xl font-black">This storefront is not available</h1>
            <p className="mt-2 text-sm text-slate-600">The address may be incorrect, or the business has not published its storefront.</p>
            <Link to="/" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-5 text-sm font-bold text-white">Return to MatMove</Link>
          </section>
        ) : (
          <>
            <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#075c49] via-[#087d6b] to-[#12699a] px-5 py-8 text-white shadow-[0_22px_60px_rgba(12,87,81,.18)] sm:px-9 sm:py-12">
              <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full border-[34px] border-white/10"/>
              <div className="relative flex flex-wrap items-end justify-between gap-5">
                <div className="max-w-2xl">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.14em]"><Store size={13}/> MatMove storefront</span>
                  <h1 className="mt-5 text-3xl font-black tracking-tight sm:text-5xl">{store.display_name}</h1>
                  {store.description && <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50 sm:text-base">{store.description}</p>}
                  {store.location_label && <p className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-white/90"><MapPin size={15}/>{store.location_label}</p>}
                  {store.delivery_enabled && <p className="mt-2 inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white">Delivery available within {Number(store.delivery_radius_km).toFixed(1)} km of this business</p>}
                </div>
                {businessContact && <a href={businessContact} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-5 text-sm font-extrabold text-emerald-900 shadow-sm"><MessageCircle size={17}/> Contact business</a>}
              </div>
            </section>
            <section className="mt-7">
              <div className="mb-4 flex items-end justify-between gap-3">
                <div><p className="text-[10px] font-black uppercase tracking-[.16em] text-emerald-800">Store catalogue</p><h2 className="mt-1 text-xl font-black sm:text-2xl">Available products</h2></div>
                <span className="rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-slate-600 shadow-sm">{products.length} item{products.length === 1 ? '' : 's'}</span>
              </div>
              {products.length ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {products.map(product => {
                    const contact = merchantWhatsApp(product.whatsapp_number || store.whatsapp_number, product.name);
                    return (
                      <article key={product.id} className="overflow-hidden rounded-3xl border border-white bg-white shadow-[0_10px_28px_rgba(22,56,72,.06)]">
                        <ProductGallery product={product}/>
                        <div className="space-y-3 p-4">
                          <div><h3 className="font-extrabold text-slate-950">{product.name}</h3>{product.category&&product.subcategory&&<div className="mt-2 flex flex-wrap gap-1.5"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800">{product.category}</span><span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-extrabold text-sky-800">{product.subcategory==='Other'?product.subcategory_other:product.subcategory}</span></div>}{product.description && <p className="mt-2 line-clamp-3 text-xs leading-5 text-slate-600">{product.description}</p>}</div>
                          <p className="text-lg font-black text-emerald-800">{catalogMoney(product.price, product.currency || 'SLE')}</p>
                          {contact && <a href={contact} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-extrabold text-white"><MessageCircle size={15}/> Ask about this product</a>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-3xl border border-white bg-white px-5 py-12 text-center shadow-sm">
                  <Store size={28} className="mx-auto text-emerald-700"/>
                  <h3 className="mt-3 font-extrabold">No available products yet</h3>
                  <p className="mt-1 text-sm text-slate-600">This business has not listed any available products.</p>
                </div>
              )}
            </section>
            <footer className="mt-8 rounded-2xl border border-white bg-white/80 px-4 py-4 text-center text-xs text-slate-500">
              A public storefront from MatMove · Movement Made Easy
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
