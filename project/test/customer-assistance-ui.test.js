import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {join} from 'node:path';import {pathToFileURL} from 'node:url';
const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',mid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const item={id:'12',message_id:mid,title:'Welcome',body:'Complete verification from Account.',destination:'kyc',created_at:'2026-10-27T12:00:00Z',read_at:null};
const base=()=>({user_id:uid,items:[{...item}],unread_count:'1',observed_max_id:'12',next_before:null});
function nodes(n){if(!n||typeof n!=='object')return[];if(Array.isArray(n))return n.flatMap(nodes);return[n,...nodes(n.props?.children)];}
function text(n){if(n==null||typeof n==='boolean')return'';if(typeof n!=='object')return String(n);if(Array.isArray(n))return n.map(text).join('');return text(n.props?.children);}
async function page(which,fn,{reply=base(),failure=null}={}){
 const dir=await mkdtemp(join(process.cwd(),'.assistance-ui-')),out=join(dir,'ui.mjs'),original={window:globalThis.window,document:globalThis.document};
 const slots=[],effects=[],calls=[],navigation=[],intervals=new Map(),channels=[];let cursor=0,dirty=true,tree,unmounted=false,identity=uid,handler=null,nextTimer=0;
 let props=which==='MatMoveHelp'?{userId:uid,context:{role:'rider'},onNavigate:d=>navigation.push(d)}:{userId:uid,onNavigate:d=>navigation.push(d)};
 const changed=(a,b)=>!a||a.length!==b?.length||a.some((v,i)=>!Object.is(v,b[i]));
 globalThis.__assistanceHooks={useState(initial){const i=cursor++;if(!(i in slots))slots[i]={value:typeof initial==='function'?initial():initial};return[slots[i].value,v=>{slots[i].value=typeof v==='function'?v(slots[i].value):v;dirty=true;}];},useRef(initial){const i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i];},useCallback(fn,deps){const i=cursor++;if(!(i in slots)||changed(slots[i].deps,deps))slots[i]={fn,deps};return slots[i].fn;},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||changed(old.deps,deps)){const s={deps,cleanup:old?.cleanup};slots[i]=s;effects.push(()=>{s.cleanup?.();s.cleanup=fn();});}}};
 globalThis.window={setTimeout:()=>++nextTimer,clearTimeout(){},setInterval(fn,ms){const id=++nextTimer;intervals.set(id,{fn,ms});return id;},clearInterval:id=>intervals.delete(id)};globalThis.document={visibilityState:'visible',addEventListener(){},removeEventListener(){}};
 globalThis.__assistanceDb={auth:{getSession:async()=>({data:{session:{user:{id:identity}}},error:null})},from(){const query={select(){return query;},eq(){return query;},order(){return query;},then(resolve,reject){return Promise.resolve({data:[],error:null}).then(resolve,reject);}};return query;},channel(name){
  const channel={name,events:[],on(event,filter,callback){this.events.push({event,filter,callback});return this;},subscribe(){this.subscribed=true;return this;}};
  channels.push(channel);return channel;
 },removeChannel(channel){channel.removed=true;return Promise.resolve('ok');},rpc(name,args){calls.push({name,args});const q={abortSignal:()=>q,then:(yes,no)=>Promise.resolve().then(async()=>{
  if(handler)return handler(name,args);
  if(failure)return{data:null,error:{message:failure}};
  if(name==='matmove_notifications')return{data:reply,error:null};
  if(name==='matmove_notification_read'){reply={...reply,items:reply.items.map(i=>({...i,read_at:'2026-10-27T13:00:00Z'})),unread_count:'0'};return{data:{user_id:uid,id:args.p_id,through:args.p_through,changed:1},error:null};}
  throw new Error('Unexpected RPC '+name);
 }).then(yes,no)};return q;}};
 try{
  await build({entryPoints:[`src/components/${which}.tsx`],tsconfig:'tsconfig.app.json',outfile:out,bundle:true,platform:'node',format:'esm',jsx:'automatic',external:['react/*','lucide-react'],plugins:[{name:'assistance-mocks',setup(b){b.onResolve({filter:/^react$/},()=>({path:'hooks',namespace:'mock'}));b.onResolve({filter:/^react-router-dom$/},()=>({path:'router',namespace:'mock'}));b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'db',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='hooks'?'export const {useState,useEffect,useRef,useCallback}=globalThis.__assistanceHooks;':a.path==='db'?'export const supabase=globalThis.__assistanceDb;':'export const useNavigate=()=>()=>{};export const useLocation=()=>({pathname:"/",search:""});export const Link=()=>null;export const Navigate=()=>null;'}));}}]});
  const module=await import(pathToFileURL(out));function render(){cursor=0;dirty=false;tree=module.default(props);for(const n of nodes(tree))if(n.type==='dialog'&&n.ref&&!n.ref.current)n.ref.current={open:false,showModal(){this.open=true;},close(){this.open=false;}};while(effects.length)effects.shift()();}
  async function settle(){for(let n=0;n<15;n++){if(dirty&&!unmounted)render();await new Promise(r=>setImmediate(r));if(n>7&&!dirty)break;}}
  const button=label=>{const n=nodes(tree).find(n=>n.type==='button'&&(text(n).trim()===label||n.props['aria-label']===label));assert.ok(n,`Missing ${label}: ${text(tree)}`);return n;};
  const h={module,calls,navigation,intervals,channels,button,settle,get nodes(){return nodes(tree);},get text(){return text(tree);},get dialog(){return nodes(tree).find(n=>n.type==='dialog');},setHandler:fn=>handler=fn,setUser:id=>identity=id,setReply:value=>reply=value,async update(value){props={...props,...value};dirty=true;await settle();},async click(label){const b=button(label);assert.ok(!b.props.disabled,`${label} disabled`);b.props.onClick();await settle();},async ask(q){nodes(tree).find(n=>n.type==='input').props.onChange({target:{value:q}});await settle();nodes(tree).find(n=>n.type==='form').props.onSubmit({preventDefault(){}});await settle();},unmount(){unmounted=true;for(const s of slots)s?.cleanup?.();}};
  await settle();await fn(h);
 }finally{if(!unmounted)for(const s of slots)s?.cleanup?.();for(const[k,v]of Object.entries(original)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}delete globalThis.__assistanceHooks;delete globalThis.__assistanceDb;await rm(dir,{recursive:true,force:true});}
}

test('Customer Support is a full-screen section with back navigation and Escape support',()=>page('CustomerSupport',async h=>{
 const trigger='Open MatMove support and social links';
 const isOpen=()=>h.nodes.some(n=>n.props?.role==='dialog'&&n.props['aria-label']==='MatMove Support & Socials');
 await h.click(trigger);assert.equal(isOpen(),true);
 await h.click('Back to account');assert.equal(isOpen(),false);

 await h.click(trigger);assert.equal(isOpen(),true);
 const overlay=h.nodes.find(n=>n.props?.role==='presentation');assert.ok(overlay);
 overlay.props.onKeyDown({key:'Escape',preventDefault(){}});await h.settle();
 assert.equal(isOpen(),false);

 await h.click(trigger);assert.equal(isOpen(),true);
 await h.click('Message MatMove Support');assert.equal(h.text.includes('Create a support request'),true);
 await h.click('Back to Support & Socials');assert.equal(h.text.includes('Connect with MatMove'),true);
}));

for(const role of ['rider','driver','merchant'])test(`${role} Help navigates only to role-supported screens without any API call`,()=>page('MatMoveHelp',async h=>{
 await h.update({context:{role}});await h.click('Open MatMove Help');assert.equal(h.dialog.ref.current.open,true);await h.ask('complete identity verification');await h.click('Open Account');assert.deepEqual(h.navigation,['account']);assert.equal(h.calls.length,0);assert.equal(h.dialog.ref.current.open,false);
 assert.equal(h.module.customerHelpSection(role==='driver'?'radar':'ride',role),'ride');assert.equal(h.module.customerHelpSection('games',role),'home');assert.throws(()=>h.module.customerHelpSection('https://external.example',role));
}));
test('Help opens every browse topic including those whose title does not match search keywords',()=>page('MatMoveHelp',async h=>{
 await h.click('Open MatMove Help');await h.click('Protect your account');assert.match(h.text,/Keep your password/);await h.click('Open Account');assert.deepEqual(h.navigation,['account']);
}));
test('unknown and sensitive questions stay local; close and Escape clear retained question and answers',()=>page('MatMoveHelp',async h=>{
 await h.click('Open MatMove Help');await h.ask('the moon is green');assert.match(h.text,/do not have a verified guide/);await h.ask('my pin is 123456');assert.match(h.text,/Keep passwords/);assert.ok(!h.text.includes('123456'));assert.equal(h.calls.length,0);
 h.dialog.props.onCancel({preventDefault(){}});await h.settle();assert.equal(h.dialog.ref.current.open,false);assert.equal(h.nodes.find(n=>n.type==='input').props.value,'');
}));
test('changed customer and revoked Admin assignments clear answers and invalidate retained navigation buttons',()=>page('MatMoveHelp',async h=>{
 await h.update({context:{role:'admin',isActive:true,permissions:['kyc']}});await h.click('Open MatMove Help');await h.ask('kyc');const old=h.button('Open KYC');await h.update({context:{role:'admin',isActive:true,permissions:[]}});old.props.onClick();await h.settle();assert.deepEqual(h.navigation,[]);assert.ok(!h.text.includes('Open KYC'));
 await h.update({userId:other,context:{role:'driver'}});assert.equal(h.dialog.ref.current.open,false);
}));
test('bell reads own inbox and only explicit mark-read writes once; opening links moves no money',()=>page('NotificationBell',async h=>{
 assert.equal(h.calls[0].name,'matmove_notifications');assert.deepEqual(h.calls[0].args,{p_before:null});await h.click('Open notifications, 1 unread');assert.equal(h.dialog.ref.current.open,true);await h.click('Open Account verification');assert.deepEqual(h.navigation,['kyc']);assert.equal(h.calls.some(c=>c.name==='matmove_notification_read'),false);
 await h.click('Open notifications, 1 unread');const b=h.button('Mark read');b.props.onClick();b.props.onClick();await h.settle();assert.equal(h.calls.filter(c=>c.name==='matmove_notification_read').length,1);assert.deepEqual(h.calls.find(c=>c.name==='matmove_notification_read').args,{p_id:'12',p_through:false});assert.match(h.text,/0 unread/);assert.ok(h.calls.every(c=>['matmove_notifications','matmove_notification_read'].includes(c.name)));
}));
test('mark all uses the last server-observed ID and a failed write never invents a successful read status',()=>page('NotificationBell',async h=>{
 h.setHandler((name,args)=>name==='matmove_notification_read'?{data:null,error:{message:'Connection lost'}}:{data:base(),error:null});await h.click('Mark all read');assert.deepEqual(h.calls.at(-1).args,{p_id:'12',p_through:true});assert.match(h.text,/Connection lost/);assert.ok(!h.text.includes('No messages yet'));assert.ok(!h.text.includes('0 unread'));
}));
test('failed inbox reads show Retry rather than empty messages or a successful zero badge',()=>page('NotificationBell',async h=>{
 assert.match(h.text,/Network unavailable/);assert.ok(!h.text.includes('No messages yet'));assert.ok(!h.text.includes('0 unread'));h.setHandler(()=>({data:base(),error:null}));await h.click('Retry notifications');assert.match(h.text,/1 unread/);
},{failure:'Network unavailable'}));
test('malformed or cross-user pages and external action destinations are rejected',()=>page('NotificationBell',async h=>{
 for(const value of [{...base(),user_id:other},{...base(),items:[{...item,destination:'https://bad.example'}]},{...base(),items:[item,item]},{...base(),next_before:'12'}])assert.throws(()=>h.module.validateInbox(value,uid));
 h.setReply({...base(),user_id:other});await h.click('Refresh');assert.match(h.text,/could not be verified/);assert.ok(!h.text.includes('Welcome'));
}));
test('changing the authenticated session prevents read status writes and another inbox read',()=>page('NotificationBell',async h=>{
 const count=h.calls.length;h.setUser(other);await h.click('Mark read');assert.equal(h.calls.length,count);assert.match(h.text,/sign-in changed/);assert.ok(!h.text.includes('Welcome'));
}));
test('polls pause while the inbox is open and a delayed read cannot publish after leaving the screen',()=>page('NotificationBell',async h=>{
 await h.click('Open notifications, 1 unread');const count=h.calls.length;const poll=[...h.intervals.values()].find(v=>v.ms===30000);poll.fn();await h.settle();assert.equal(h.calls.length,count);
 await h.click('Close notifications');let resolve;h.setHandler(()=>new Promise(r=>resolve=r));h.button('Refresh').props.onClick();await h.settle();assert.ok(resolve);h.unmount();resolve({data:{...base(),items:[{...item,title:'Late update'}]},error:null});await h.settle();assert.ok(!h.text.includes('Late update'));
}));
test('header keeps its notification bell on Home and Account exposes its dedicated inbox row',async()=>{
 const app=await readFile('src/App.tsx','utf8');
 for(const name of ['MatMoveHelp','NotificationBell','AccountProfile','PortalGuide'])assert.ok(app.includes(name));
 assert.match(app,/const AccountIdentity = lazy\(/);
 assert.match(app,/aria-label="Open your profile"/);
 assert.match(app,/customerHelpSection\(destination,role\)/);
 const accountStart=app.indexOf('function AccountSection('),accountEnd=app.indexOf('function PortalNavigation',accountStart);
 const account=app.slice(accountStart,accountEnd);
 assert.match(account,/<NotificationBell[^>]*variant="account"/);
 const headerStart=app.indexOf('const accountHeader='),headerEnd=app.indexOf('</header>',headerStart);
 const header=app.slice(headerStart,headerEnd);
 assert.match(header,/<NotificationBell/);
 assert.ok(!header.includes("activeSection==='account'&&("));
 assert.ok(header.includes("activeSection==='home'&&("));
 assert.match(app,/return <PortalContent \/>;/);
 assert.doesNotMatch(app,/CustomerPasscode|CustomerAppSecurity|onPrivacyLock/);
});

test('customer workspace has no numeric app passcode gate or manual lock control',async()=>{
 const app=await readFile('src/App.tsx','utf8');
 const auth=await readFile('src/pages/AuthPages.tsx','utf8');
 const pages=await readFile('src/pages/PasswordPages.tsx','utf8');
 const reset=await readFile('src/pages/UpdatePassword.tsx','utf8');
 const service=await readFile('src/services/authService.ts','utf8');
 assert.match(app,/return <PortalContent \/>;/);
 assert.match(app,/<PasskeySecurity key=\{profile\.id\} userId=\{profile\.id\}\/\>/);
 assert.doesNotMatch(app,/CustomerPasscode|CustomerAppSecurity|matmove_customer_passcode|deletePin|Lock app|forgot-passcode|reset-passcode/i);
 assert.doesNotMatch(auth,/Forgot passcode|forgot-passcode|reset-passcode/i);
 assert.doesNotMatch(pages,/ForgotPasscode|passcode|Passcode/);
 assert.doesNotMatch(reset,/customerPasscode|newPin|passcode|Passcode/);
 assert.doesNotMatch(service,/resetPasscode|reset-passcode/);
 assert.match(auth,/Forgot password\?/);
 assert.match(reset,/supabase\.auth\.updateUser\(\{ password \}\)/);
});

test('an Admin global notification deletion event refreshes the recipient inbox from the shared message RPC',()=>page('NotificationBell',async h=>{
 const channel=h.channels.find(c=>c.events.some(e=>e.filter.table==='matmove_notification_messages'));
 assert.ok(channel,'shared message realtime subscription missing');
 const event=channel.events.find(e=>e.filter.table==='matmove_notification_messages');
 assert.equal(event.event,'postgres_changes');
 assert.equal(event.filter.event,'*');
 const before=h.calls.filter(c=>c.name==='matmove_notifications').length;
 event.callback({eventType:'UPDATE'});
 await h.settle();
 const after=h.calls.filter(c=>c.name==='matmove_notifications').length;
 assert.equal(after,before+1);
 assert.ok(h.calls.every(c=>c.name==='matmove_notifications'||c.name==='matmove_notification_read'));
}));


test('Account Security only exposes customer passkey management',async()=>{
 const app=await readFile('src/App.tsx','utf8');
 const profile=await readFile('src/components/AccountProfile.tsx','utf8');
 assert.match(app,/activePanel === 'security'/);
 assert.doesNotMatch(app,/CustomerAppSecurity|App passcode|forgot-passcode|reset-passcode/i);
 assert.match(app,/<PasskeySecurity key=\{profile\.id\} userId=\{profile\.id\}\/\>/);
 assert.match(app,/<b>Security<\/b>/);
 assert.match(profile,/export function PasskeySecurity/);
 assert.match(profile,/>Biometrics<\/b>/);
 assert.match(profile,/Face ID or fingerprint on this device/);
});
