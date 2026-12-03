import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';

type RewardState='pending'|'processing'|'completed'|'review_required'|'failed';
type Reward={id:string;kind:'inviter'|'new_user';amountMinor:'100';currency:'SLE';state:RewardState;createdAt:string};
type History={userId:string;rewards:Reward[];hasMore:boolean;nextCursor:string|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const labels:Record<RewardState,string>={pending:'Pending eligibility checks',processing:'Payment processing',completed:'Credited',review_required:'Needs review',failed:'Payment failed'};
const details:Record<RewardState,string>={
 pending:'Required verification, approval and campaign checks must finish before a payment can start.',
 processing:'The original payment is being checked. It is not yet confirmed as credited.',
 completed:'A matching payment receipt confirmed this reward. Refresh Wallet to check your current balance.',
 review_required:'MatMove must review the original request. This reward is not confirmed as credited.',
 failed:'The original payment failed. This reward is not credited; contact support if you need help.',
};
const exactKeys=(value:object,keys:string[])=>Object.keys(value).length===keys.length&&Object.keys(value).every(k=>keys.includes(k));
export function validateRewardHistory(value:unknown,userId:string):History{
 const v=value as History;
 if(!v||!exactKeys(v,['userId','rewards','hasMore','nextCursor'])||!uuid.test(userId)||v.userId!==userId||
  typeof v.hasMore!=='boolean'||!Array.isArray(v.rewards)||v.rewards.length>50||
  (v.hasMore&&(v.rewards.length!==50||typeof v.nextCursor!=='string'||!v.nextCursor||v.nextCursor.length>2048))||
  (!v.hasMore&&v.nextCursor!==null))throw new Error('Your reward history could not be verified.');
 const seen=new Set<string>();
 const rewards=v.rewards.map(r=>{
  if(!r||!exactKeys(r,['id','kind','amountMinor','currency','state','createdAt'])||typeof r.id!=='string'||!uuid.test(r.id)||
   seen.has(r.id.toLowerCase())||!['inviter','new_user'].includes(r.kind)||r.amountMinor!=='100'||r.currency!=='SLE'||
   !Object.prototype.hasOwnProperty.call(labels,r.state)||typeof r.createdAt!=='string'||
   !/^\d{4}-\d{2}-\d{2}T/.test(r.createdAt)||!Number.isFinite(Date.parse(r.createdAt)))throw new Error('Your reward history could not be verified.');
  seen.add(r.id.toLowerCase());
  return{id:r.id,kind:r.kind,amountMinor:r.amountMinor,currency:r.currency,state:r.state,createdAt:r.createdAt};
 });
 return{userId,rewards,hasMore:v.hasMore,nextCursor:v.nextCursor};
}

export default function ReferralRewardHistory({userId}:{userId:string}){
 const [result,setResult]=useState<History|null>(null);
 const [loading,setLoading]=useState(true);
 const [loadingMore,setLoadingMore]=useState(false);
 const [error,setError]=useState('');
 const [moreError,setMoreError]=useState('');
 const [showAll,setShowAll]=useState(false);
 const mounted=useRef(false),current=useRef(userId),epoch=useRef(0),busy=useRef(false),request=useRef<AbortController|null>(null);
 current.current=userId;
 const requestPage=useCallback(async(cursor:string|null,signal:AbortSignal)=>{
  const session=await supabase.auth.getSession();
  if(session.error||session.data.session?.user.id!==userId||!session.data.session.access_token)throw new Error('Sign-in changed. Reopen Account to check your rewards.');
  const body={action:'referral_status',userId,...(cursor?{cursor}:{})};
  const response=await fetch('/api/get-live-wallet',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.data.session.access_token}`},body:JSON.stringify(body)});
  if(!response.ok)throw new Error('Reward history is temporarily unavailable. Try again.');
  const value=validateRewardHistory(await response.json(),userId);
  const after=await supabase.auth.getSession();
  if(after.error||after.data.session?.user.id!==userId)throw new Error('Sign-in changed. Reopen Account to check your rewards.');
  return value;
 },[userId]);
 const reload=useCallback(async()=>{
  if(busy.current)return;
  busy.current=true;const generation=++epoch.current,abort=new AbortController();request.current=abort;
  const alive=()=>mounted.current&&current.current===userId&&epoch.current===generation;
  setLoading(true);setLoadingMore(false);setResult(null);setShowAll(false);setError('');setMoreError('');
  let timer=0;
  try{
   const value=await Promise.race([requestPage(null,abort.signal),new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>{abort.abort();reject(new Error('Reward history timed out. Try again.'));},15000);})]);
   if(alive()&&!abort.signal.aborted)setResult(value);
  }catch(e:unknown){if(alive())setError(e instanceof Error&&/^(Sign-in changed|Reward history|Your reward history)/.test(e.message)?e.message:'Reward history is temporarily unavailable. Try again.');}
  finally{window.clearTimeout(timer);abort.abort();if(alive()){busy.current=false;setLoading(false);}}
 },[userId,requestPage]);
 const loadMore=useCallback(async()=>{
  if(busy.current||loadingMore||!result?.hasMore||!result.nextCursor)return;
  busy.current=true;const generation=++epoch.current,abort=new AbortController();request.current=abort;
  const alive=()=>mounted.current&&current.current===userId&&epoch.current===generation;
  setLoadingMore(true);setMoreError('');
  let timer=0;
  try{
   const page=await Promise.race([requestPage(result.nextCursor,abort.signal),new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>{abort.abort();reject(new Error('Reward history timed out. Try again.'));},15000);})]);
   if(!alive()||abort.signal.aborted)return;
   const known=new Set(result.rewards.map(row=>row.id.toLowerCase()));
   if(page.rewards.some(row=>known.has(row.id.toLowerCase())))throw new Error('Reward history pages overlapped. Refresh and retry.');
   setResult(previous=>{
    if(!previous||previous.userId!==userId)return previous;
    return{...page,rewards:[...previous.rewards,...page.rewards]};
   });
  }catch(e:unknown){if(alive())setMoreError(e instanceof Error&&/^(Sign-in changed|Reward history|Reward history pages)/.test(e.message)?e.message:'Reward history is temporarily unavailable. Try again.');}
  finally{window.clearTimeout(timer);abort.abort();if(alive()){busy.current=false;setLoadingMore(false);}}
 },[userId,result,loadingMore,requestPage]);
 useEffect(()=>{
  mounted.current=true;busy.current=false;setResult(null);setError('');setMoreError('');void reload();
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
   if(session?.user.id===userId)return;
   epoch.current++;request.current?.abort();busy.current=false;setResult(null);setShowAll(false);setLoadingMore(false);
   setLoading(false);setError('Sign-in changed. Reopen Account to check your rewards.');
  });
  return()=>{mounted.current=false;epoch.current++;request.current?.abort();subscription.unsubscribe();};
 },[userId,reload]);
 const own=result?.userId===userId?result:null;
 const visibleRewards=own?(showAll?own.rewards:own.rewards.slice(0,5)):[];
 const canViewAll=Boolean(own&&(own.rewards.length>5||own.hasMore));
 return <section aria-label="Your reward history" className="mt-5 border-t border-slate-200 pt-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-bold text-slate-950">Your reward history</h3>
   <div className="flex items-center gap-3">
    {canViewAll&&!showAll&&<button type="button" onClick={()=>setShowAll(true)} className="min-h-11 text-sm font-bold text-emerald-800">View All</button>}
    {showAll&&<button type="button" onClick={()=>setShowAll(false)} className="min-h-11 text-sm font-bold text-slate-700">Recent rewards</button>}
    <button type="button" disabled={loading||loadingMore} onClick={()=>void reload()} className="min-h-11 text-sm font-bold text-emerald-800 disabled:opacity-50">Refresh reward history</button>
   </div>
  </div>
  <p className="text-xs leading-relaxed text-slate-600">Pending and processing rewards are not spendable wallet money. This list shows only your rewards.</p>
  {loading&&<p role="status" className="mt-3 text-sm">Loading reward history…</p>}
  {error&&<p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}
  {!loading&&!error&&own&&<>
   {own.rewards.length===0?<p className="mt-3 text-sm text-slate-600">No referral rewards recorded for your account yet.</p>:<ul className="mt-3 space-y-3">{visibleRewards.map(r=><li key={r.id} className="rounded-xl border border-slate-200 p-3">
    <div className="flex flex-wrap justify-between gap-2"><span className="text-sm font-bold">{r.kind==='inviter'?'Friend signup reward':'Your signup reward'} · SLE 1</span><span className={`text-sm font-bold ${r.state==='completed'?'text-emerald-800':'text-amber-900'}`}>{labels[r.state]}</span></div>
    <p className="mt-1 text-xs leading-relaxed text-slate-600">{details[r.state]}</p><time dateTime={r.createdAt} className="mt-2 block text-xs text-slate-500">{new Date(r.createdAt).toLocaleString('en-GB',{timeZone:'Africa/Freetown'})}</time>
   </li>)}</ul>}
   {showAll&&moreError&&<p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{moreError}</p>}
   {showAll&&own.hasMore&&<button type="button" disabled={loadingMore} onClick={()=>void loadMore()} className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50">{loadingMore?'Loading more rewards…':'Load 50 more rewards'}</button>}
   {showAll&&!own.hasMore&&own.rewards.length>0&&!loadingMore&&<p className="mt-3 text-center text-xs text-slate-500">All {own.rewards.length.toLocaleString()} of your reward records have been loaded.</p>}
  </>}
 </section>;
}
