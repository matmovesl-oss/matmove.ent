import {useEffect,useState} from 'react';
import {BellRing,LoaderCircle} from 'lucide-react';
import {supabase} from '@/lib/supabase';

type Preferences={user_id:string;promotional_updates:boolean};

export default function NotificationPreferences({userId}:{userId:string}) {
  const [enabled,setEnabled]=useState(false);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    let live=true;
    setLoading(true);setError('');setNotice('');
    void (async()=>{
      try {
        const {data,error}=await supabase.rpc('matmove_notification_preferences');
        if(error)throw error;
        if(!live)return;
        if(data?.user_id!==userId||typeof data?.promotional_updates!=='boolean')throw new Error('Notification preferences could not be verified.');
        setEnabled(data.promotional_updates);
      } catch(err) {
        if(live)setError(err instanceof Error?err.message:'Notification preferences are unavailable.');
      } finally {
        if(live)setLoading(false);
      }
    })();
    return()=>{live=false;};
  },[userId]);

  async function update(next:boolean) {
    if(busy||loading)return;
    const previous=enabled;
    setEnabled(next);setBusy(true);setError('');setNotice('');
    try {
      const {data,error}=await supabase.rpc('matmove_notification_preferences_update',{p_promotional_updates:next});
      if(error)throw error;
      if(data?.user_id!==userId||data?.promotional_updates!==next||data?.updated!==true)throw new Error('MatMove did not confirm this preference change.');
      setNotice(next?'Promotional updates enabled.':'Promotional updates disabled.');
    } catch(err) {
      setEnabled(previous);
      setError(err instanceof Error?err.message:'Your preference could not be saved.');
    } finally {setBusy(false);}
  }

  return <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="mm-notification-preferences-title">
    <div className="flex items-start gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700"><BellRing size={19}/></span>
      <div className="min-w-0 flex-1">
        <h2 id="mm-notification-preferences-title" className="text-sm font-bold text-slate-900">Notification preferences</h2>
        <p className="mt-1 text-xs leading-5 text-slate-600">Choose whether to receive optional MatMove announcements, events and game promotions in your inbox.</p>
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
          <span className="min-w-0"><b className="block text-sm text-slate-800">Promotional updates</b><small className="text-xs text-slate-500">Optional offers, events and games</small></span>
          <button type="button" role="switch" aria-checked={enabled} aria-label="Promotional updates" disabled={loading||busy} onClick={()=>void update(!enabled)} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${enabled?'bg-emerald-700':'bg-slate-300'}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled?'translate-x-6':'translate-x-1'}`}/>
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-4 text-slate-500">Ride, wallet, payment, account and KYC notifications remain enabled. Safety & Emergency support stays available regardless of this preference.</p>
        {loading&&<p role="status" className="mt-2 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle size={13} className="animate-spin"/>Loading preferences…</p>}
        {busy&&<p role="status" className="mt-2 text-xs text-slate-500">Saving preference…</p>}
        {error&&<p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
        {notice&&<p role="status" className="mt-2 text-xs text-emerald-700">{notice}</p>}
      </div>
    </div>
  </section>;
}
