import test from 'node:test';
import assert from 'node:assert/strict';
import {createReferralApi} from '../server/referral-api.js';

const userId='11111111-1111-4111-8111-111111111111';
const otherId='22222222-2222-4222-8222-222222222222';
const uid=n=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0');
const reward=(n,beneficiary=userId,createdAt)=>({
 id:uid(n),beneficiary_id:beneficiary,kind:n%2?'inviter':'new_user',amount_minor:100,currency:'SLE',
 state:'pending',provider_id:null,created_at:createdAt||new Date(Date.UTC(2026,10,1,0,0,n)).toISOString()
});
function response(){
 return {headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
}
function database(rows,{role='rider',authUser=userId}={}){
 const calls=[];
 const db={
  auth:{async getUser(token){calls.push({authToken:token});return{data:{user:{id:authUser}},error:null};}},
  from(table){
   const query={filters:[],cursor:null,cutoff:null,max:51,table,
    select(columns){this.columns=columns;return this;},
    eq(key,value){this.filters.push([key,value]);return this;},
    lte(key,value){assert.equal(key,'created_at');this.cutoff=value;return this;},
    or(value){
     const match=/^created_at\.lt\.(.+),and\(created_at\.eq\.(.+),id\.lt\.([a-f0-9-]{36})\)$/.exec(value);
     if(!match)throw new Error('Malformed keyset filter: '+value);
     this.cursor={createdAt:match[2],id:match[3]};return this;
    },
    order(){return this;},
    limit(value){this.max=value;return this;},
    async maybeSingle(){
     if(table==='profiles')return{data:{id:userId,role},error:null};
     if(table==='matmove_staff_access')return{data:null,error:null};
     throw new Error('Unexpected maybeSingle '+table);
    },
    then(resolve,reject){
     let data=[];
     if(table==='user_roles')data=[];
     else if(table==='matmove_referral_rewards'){
      const beneficiary=this.filters.find(([key])=>key==='beneficiary_id')?.[1];
      data=rows.filter(row=>row.beneficiary_id===beneficiary);
      if(this.cutoff)data=data.filter(row=>Date.parse(row.created_at)<=Date.parse(this.cutoff));
      if(this.cursor)data=data.filter(row=>Date.parse(row.created_at)<Date.parse(this.cursor.createdAt)||
       (row.created_at===this.cursor.createdAt&&row.id<this.cursor.id));
      data.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id));
      data=data.slice(0,this.max);
     }else throw new Error('Unexpected table '+table);
     return Promise.resolve({data,error:null}).then(resolve,reject);
    }
   };
   return query;
  },
  async rpc(name){calls.push({rpc:name});throw new Error('Reward status must not call any RPC.');}
 };
 return{db,calls};
}
async function call(api,body,{auth=userId}={}){
 const res=response();
 await api.status({method:'POST',headers:{authorization:'Bearer unit-test-token'},query:{},body},res);
 return res;
}

test('reward history uses an authenticated beneficiary-scoped cursor and never invokes payment processing',async()=>{
 const rows=Array.from({length:53},(_,i)=>reward(i+1));
 rows.push(reward(999,otherId,new Date(Date.UTC(2026,11,2)).toISOString()));
 const f=database(rows);
 const api=createReferralApi({database:()=>f.db});
 const first=await call(api,{action:'referral_status',userId});
 assert.equal(first.code,200);
 assert.equal(first.body.userId,userId);
 assert.equal(first.body.rewards.length,50);
 assert.equal(first.body.hasMore,true);
 assert.equal(typeof first.body.nextCursor,'string');
 assert.ok(first.body.rewards.every(row=>!('beneficiary_id' in row)&&!('provider_id' in row)));
 const decoded=JSON.parse(Buffer.from(first.body.nextCursor,'base64url').toString('utf8'));
 assert.deepEqual(Object.keys(decoded).sort(),['createdAt','cutoff','id']);
 const second=await call(api,{action:'referral_status',userId,cursor:first.body.nextCursor});
 assert.equal(second.code,200);
 assert.equal(second.body.rewards.length,3);
 assert.equal(second.body.hasMore,false);
 assert.equal(second.body.nextCursor,null);
 const ids=[...first.body.rewards,...second.body.rewards].map(row=>row.id);
 assert.equal(ids.length,53);
 assert.equal(new Set(ids).size,53);
 assert.ok(!ids.includes(uid(999)));
 assert.equal(f.calls.filter(c=>c.rpc).length,0);
 assert.equal(f.calls.filter(c=>c.authToken==='unit-test-token').length,2);
});

test('reward cursor rejects malformed, tampered, oversized and future-position values',async()=>{
 const api=createReferralApi({database:()=>database([]).db});
 for(const cursor of ['not-a-cursor','!!!!',Buffer.from(JSON.stringify({id:uid(1),createdAt:'2026-12-03T00:00:00Z',cutoff:'2026-12-02T00:00:00Z'})).toString('base64url'),'x'.repeat(2049)]){
  const res=await call(api,{action:'referral_status',userId,cursor});
  assert.equal(res.code,400);
  assert.match(res.body.error,/cursor/i);
 }
});

test('customer ownership and role checks remain in force for every cursor page',async()=>{
 const api=createReferralApi({database:()=>database([]).db});
 const mismatch=await call(api,{action:'referral_status',userId:otherId});
 assert.equal(mismatch.code,403);
 const staffApi=createReferralApi({database:()=>database([],{role:'admin'}).db});
 const staff=await call(staffApi,{action:'referral_status',userId});
 assert.equal(staff.code,403);
});
