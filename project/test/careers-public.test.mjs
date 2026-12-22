import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { validateCareerUploadInput, validateCareerApplicationInput, validateCareerCvSignature, sendCareerConfirmationEmail, createCareerApplicationHandler } from '../server/careers-public.js';

const vacancyId='11111111-2222-4333-8444-555555555555';
const validUpload={vacancyId,fileName:'CV.pdf',contentType:'application/pdf',size:125000};
const validApplication={
  vacancyId,fullName:'Ada Conteh',email:'ada@example.com',phone:'+232 76 123 456',
  country:'Sierra Leone',city:'Freetown',yearsExperience:5,education:'BSc Business Administration',
  currentRole:'Product Manager',motivation:'I want to help improve how people and businesses move across Sierra Leone.',
  cvPath:'incoming/'+vacancyId+'/01234567-89ab-4cde-8fab-0123456789ab.pdf',
  cvFileName:'CV.pdf',cvContentType:'application/pdf',cvSize:125000,consent:true
};

test('Careers CV uploads accept only matching PDF, DOC and DOCX file types under 10 MB',()=>{
  assert.equal(validateCareerUploadInput(validUpload).extension,'pdf');
  assert.equal(validateCareerUploadInput({...validUpload,fileName:'CV.doc',contentType:'application/msword'}).extension,'doc');
  assert.equal(validateCareerUploadInput({...validUpload,fileName:'CV.docx',contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}).extension,'docx');
  assert.throws(()=>validateCareerUploadInput({...validUpload,size:10*1024*1024+1}),e=>e.status===400);
  assert.throws(()=>validateCareerUploadInput({...validUpload,fileName:'CV.pdf.exe'}),e=>e.status===400);
  assert.throws(()=>validateCareerUploadInput({...validUpload,fileName:'CV.pdf',contentType:'text/html'}),e=>e.status===400);
});


test('CV signature validation rejects files whose actual bytes do not match the claimed document type',()=>{
  assert.equal(validateCareerCvSignature('application/pdf',new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x37])),true);
  assert.equal(validateCareerCvSignature('application/msword',new Uint8Array([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])),true);
  assert.equal(validateCareerCvSignature('application/vnd.openxmlformats-officedocument.wordprocessingml.document',new Uint8Array([0x50,0x4b,0x03,0x04,0x14,0x00,0x00,0x00])),true);
  assert.equal(validateCareerCvSignature('application/pdf',new Uint8Array([0x50,0x4b,0x03,0x04])),false);
  assert.equal(validateCareerCvSignature('application/msword',new Uint8Array([0x25,0x50,0x44,0x46])),false);
  assert.equal(validateCareerCvSignature('application/pdf',new Uint8Array([0x25,0x50])),false);
});

test('Public application validation requires contact details, motivation, consent and a vacancy-scoped private CV path',()=>{
  const result=validateCareerApplicationInput(validApplication);
  assert.equal(result.email,'ada@example.com');
  assert.equal(result.country,'Sierra Leone');
  assert.equal(result.cvPath,validApplication.cvPath);
  assert.throws(()=>validateCareerApplicationInput({...validApplication,consent:false}),e=>e.status===400);
  assert.throws(()=>validateCareerApplicationInput({...validApplication,motivation:'Too short'}),e=>e.status===400);
  assert.throws(()=>validateCareerApplicationInput({...validApplication,email:'not-an-email'}),e=>e.status===400);
  assert.throws(()=>validateCareerApplicationInput({...validApplication,cvPath:'incoming/other-role/file.pdf'}),e=>e.status===400);
  assert.throws(()=>validateCareerApplicationInput({...validApplication,website:'spam'}),e=>e.status===400);
});

test('Public Careers service keeps candidate records server-side and rate limits upload and submission endpoints',async()=>{
  const server=await readFile(new URL('../server/careers-public.js',import.meta.url),'utf8');
  const migration=await readFile(new URL('../supabase/migrations/20261221155257_matmove_careers_recruitment_v1.sql',import.meta.url),'utf8');
  assert.match(server,/createSignedUploadUrl/);
  assert.match(server,/createCareerApplicationHandler/);
  assert.match(server,/validateCareerCvSignature/);
  assert.match(server,/storage\.from\(BUCKET\)\.remove\(\[uploadedPath\]\)/);
  assert.match(server,/matmove_career_consume_rate_limit/);
  assert.match(migration,/matmove-career-documents/);
  assert.match(migration,/public = false/);
  assert.match(migration,/matmove_career_applications enable row level security/);
  assert.match(migration,/revoke all on public\.matmove_career_applications from public, anon, authenticated/);
  assert.match(migration,/grant execute on function public\.matmove_career_consume_rate_limit/);
});

test('Careers endpoints use one Vercel function and preserve their existing public URLs',async()=>{
  const apiFiles=await readdir(new URL('../api/',import.meta.url));
  const vercel=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  const walletCreate=await readFile(new URL('../api/create-monime-wallet.js',import.meta.url),'utf8');
  const careers=await readFile(new URL('../api/careers.js',import.meta.url),'utf8');
  const routes=vercel.routes.filter(route=>route.src&&route.dest);
  const dollar=String.fromCharCode(36);
  assert.equal(apiFiles.length,12);
  assert.match(careers,/createCareerUploadHandler/);
  assert.match(careers,/createCareerApplicationHandler/);
  assert.match(walletCreate,/req\.query\?\.currency === 'USD'/);
  assert.ok(routes.some(route=>route.src.startsWith('/api/careers-upload/')&&route.src.endsWith(dollar)&&route.dest==='/api/careers?action=upload'));
  assert.ok(routes.some(route=>route.src.startsWith('/api/careers-apply/')&&route.src.endsWith(dollar)&&route.dest==='/api/careers?action=apply'));
  assert.ok(routes.some(route=>route.src.startsWith('/api/create-usd-wallet/')&&route.src.endsWith(dollar)&&route.dest==='/api/create-monime-wallet?currency=USD'));
});


test('Public Careers page adapts its content and application form from phone through desktop widths',async()=>{
  const page=await readFile(new URL('../src/pages/CareersPage.tsx',import.meta.url),'utf8');
  assert.match(page,/w-full min-w-0 overflow-x-hidden/);
  assert.match(page,/text-\[clamp\(2rem,7\.5vw,3\.75rem\)\]/);
  assert.match(page,/sm:grid-cols-2 xl:grid-cols-3/);
  assert.match(page,/xl:grid-cols-\[\.92fr_1\.08fr\]/);
  assert.match(page,/min-h-11 w-full/);
  assert.match(page,/text-base lg:text-sm/);
  assert.ok((page.match(/text-base lg:text-sm/g)||[]).length>=12);
  assert.match(page,/sm:grid-cols-2/);
});


test('Career application confirmation uses the server-side Resend key and a retry-safe idempotency key',async()=>{
  let sentRequest=null;
  const sent=await sendCareerConfirmationEmail({
    email:'ada@example.com',fullName:'Ada Conteh',vacancyTitle:'Product Lead',
    referenceCode:'MM-ABC1234567',applicationId:vacancyId,
  },{
    RESEND_API_KEY:'re_test_only',
    CAREERS_FROM_EMAIL:'MatMove Careers <careers@matmove.space>',
  },async(url,options)=>{
    sentRequest={url,options};
    return {ok:true,json:async()=>({id:'email_test_123'})};
  });
  assert.equal(sent,true);
  assert.equal(sentRequest.url,'https://api.resend.com/emails');
  assert.equal(sentRequest.options.headers.Authorization,'Bearer re_test_only');
  assert.equal(sentRequest.options.headers['Idempotency-Key'],'matmove-careers-'+vacancyId);
  const payload=JSON.parse(sentRequest.options.body);
  assert.deepEqual(payload.to,['ada@example.com']);
  assert.equal(payload.from,'MatMove Careers <careers@matmove.space>');
  assert.match(payload.text,/MM-ABC1234567/);

  let called=false;
  const notConfigured=await sendCareerConfirmationEmail({email:'ada@example.com',fullName:'Ada',vacancyTitle:'Product Lead',referenceCode:'MM-123',applicationId:vacancyId},{RESEND_API_KEY:'re_test_only'},async()=>{called=true;return {ok:true,json:async()=>({id:'x'})};});
  assert.equal(notConfigured,false);
  assert.equal(called,false);
  const rejected=await sendCareerConfirmationEmail({email:'ada@example.com',fullName:'Ada',vacancyTitle:'Product Lead',referenceCode:'MM-123',applicationId:vacancyId},{RESEND_API_KEY:'re_test_only',CAREERS_FROM_EMAIL:'careers@matmove.space'},async()=>({ok:false,status:403,json:async()=>({})}));
  assert.equal(rejected,false);
});

test('Career application receipt explains when an email confirmation could not be sent',async()=>{
  const page=await readFile(new URL('../src/pages/CareersPage.tsx',import.meta.url),'utf8');
  assert.match(page,/emailSent: result\.emailSent === true/);
  assert.match(page,/We could not send the confirmation email automatically/);
});


test('Successful Careers application save returns a receipt and sends confirmation with the selected vacancy title',async()=>{
  const savedEvents=[];
  let emailPayload=null;
  const client={
    rpc:async()=>({data:true,error:null}),
    from(table){
      if(table==='matmove_career_vacancies') return {
        select:()=>({eq:()=>({maybeSingle:async()=>({data:{
          id:vacancyId,slug:'product-lead',title:'Product Lead',status:'open',closing_at:null
        },error:null})})})
      };
      if(table==='matmove_career_applications') return {
        insert:()=>({select:()=>({single:async()=>({data:{
          id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',reference_code:'MM-ABC1234567'
        },error:null})})})
      };
      if(table==='matmove_career_application_events') return {
        insert:async(event)=>{savedEvents.push(event);return {data:null,error:null};}
      };
      throw new Error('Unexpected table: '+table);
    },
    storage:{
      from:()=>({
        list:async(folder,options)=>({data:[{name:options.search,metadata:{size:validApplication.cvSize,mimetype:'application/pdf'}}],error:null}),
        download:async()=>({data:new Blob([new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x37])]),error:null}),
        remove:async()=>({data:[],error:null})
      })
    }
  };
  const env={
    SUPABASE_URL:'https://matmove-test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY:'service-role-test',
    CAREERS_RATE_LIMIT_SECRET:'rate-limit-test',
    RESEND_API_KEY:'re_test_only',
    CAREERS_FROM_EMAIL:'MatMove Careers <careers@mail.matmove.space>'
  };
  const handler=createCareerApplicationHandler({
    env,
    clientFactory:()=>client,
    fetchImpl:async(_url,options)=>{
      emailPayload=JSON.parse(options.body);
      return {ok:true,json:async()=>({id:'email_test_123'})};
    }
  });
  const response={
    statusCode:0,body:null,
    setHeader(){},
    status(code){this.statusCode=code;return this;},
    json(body){this.body=body;return this;}
  };
  await handler({method:'POST',body:{...validApplication},headers:{'x-real-ip':'192.0.2.44'},socket:{}},response);
  assert.equal(response.statusCode,201);
  assert.equal(response.body.success,true);
  assert.equal(response.body.referenceCode,'MM-ABC1234567');
  assert.equal(response.body.emailSent,true);
  assert.match(emailPayload.text,/Position: Product Lead/);
  assert.equal(savedEvents.length,1);
  assert.equal(savedEvents[0].new_status,'new');
});
