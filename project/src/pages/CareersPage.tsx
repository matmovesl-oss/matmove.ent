import { useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Briefcase, CheckCircle2, FileText, MapPin, UploadCloud } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type Vacancy = {
  id: string;
  title: string;
  slug: string;
  location: string;
  employment_type: string;
  summary: string;
  description: string;
  responsibilities: string[];
  qualifications: string[];
  preferred_qualifications: string[];
  salary_note: string;
  closing_at: string | null;
};

type FormState = {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  yearsExperience: string;
  education: string;
  currentRole: string;
  motivation: string;
  linkedinUrl: string;
  portfolioUrl: string;
  website: string;
};

const emptyForm: FormState = {
  fullName: '', email: '', phone: '', country: 'Sierra Leone', city: 'Freetown',
  yearsExperience: '', education: '', currentRole: '', motivation: '',
  linkedinUrl: '', portfolioUrl: '', website: '',
};

const acceptedMime = new Map([
  ['pdf', 'application/pdf'],
  ['doc', 'application/msword'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
]);

function friendlyError(value: unknown, fallback: string) {
  return value instanceof Error && value.message ? value.message : fallback;
}

function formatClosing(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function CareersPage() {
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState<FormState>(emptyForm);
  const [cv, setCv] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<{referenceCode:string;message:string;emailSent:boolean}|null>(null);
  const formRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    async function loadVacancies() {
      setLoading(true);
      setLoadError('');
      const { data, error: queryError } = await supabase
        .from('matmove_career_vacancies')
        .select('id,title,slug,location,employment_type,summary,description,responsibilities,qualifications,preferred_qualifications,salary_note,closing_at')
        .eq('status', 'open')
        .order('created_at', { ascending: true });
      if (!live) return;
      if (queryError) {
        setLoadError('Our vacancies are temporarily unavailable. Please refresh the page to try again.');
        setVacancies([]);
      } else {
        const rows = (data || []) as Vacancy[];
        const openRows = rows.filter(row => !row.closing_at || Date.parse(row.closing_at) > Date.now());
        setVacancies(openRows);
        setSelectedId(current => openRows.some(row => row.id === current) ? current : (openRows[0]?.id || ''));
      }
      setLoading(false);
    }
    void loadVacancies();
    return () => { live = false; };
  }, []);

  const selected = useMemo(() => vacancies.find(item => item.id === selectedId) || vacancies[0] || null, [vacancies, selectedId]);
  const update = (field: keyof FormState, value: string) => setForm(current => ({ ...current, [field]: value }));

  function chooseVacancy(id: string) {
    setSelectedId(id);
    setError('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function selectCv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    setError('');
    if (!file) { setCv(null); return; }
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    const expected = acceptedMime.get(extension);
    const actual = file.type || expected || '';
    if (!expected || actual !== expected) {
      setCv(null);
      event.target.value = '';
      setError('Please choose a CV in PDF, DOC or DOCX format.');
      return;
    }
    if (file.size < 1 || file.size > 10 * 1024 * 1024) {
      setCv(null);
      event.target.value = '';
      setError('Your CV must be no larger than 10 MB.');
      return;
    }
    setCv(file);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selected) return;
    setError('');
    if (!cv) { setError('Please attach your CV before submitting.'); return; }
    if (!consent) { setError('Please confirm the application privacy notice.'); return; }
    setBusy(true);
    try {
      const contentType = cv.type || acceptedMime.get(cv.name.split('.').pop()?.toLowerCase() || '') || '';
      const uploadResponse = await fetch('/api/careers-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vacancyId: selected.id,
          fileName: cv.name,
          contentType,
          size: cv.size,
          website: form.website,
        }),
      });
      const upload = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok || !upload.path || !upload.token) throw new Error(upload.error || 'Secure CV upload could not be started.');

      const { error: storageError } = await supabase.storage
        .from(upload.bucket || 'matmove-career-documents')
        .uploadToSignedUrl(upload.path, upload.token, cv, { contentType, upsert: false });
      if (storageError) throw new Error('Your CV could not be uploaded securely. Please retry.');

      const applicationResponse = await fetch('/api/careers-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vacancyId: selected.id,
          fullName: form.fullName,
          email: form.email,
          phone: form.phone,
          country: form.country,
          city: form.city,
          yearsExperience: Number(form.yearsExperience),
          education: form.education,
          currentRole: form.currentRole,
          motivation: form.motivation,
          linkedinUrl: form.linkedinUrl,
          portfolioUrl: form.portfolioUrl,
          cvPath: upload.path,
          cvFileName: cv.name,
          cvContentType: contentType,
          cvSize: cv.size,
          consent,
          website: form.website,
        }),
      });
      const result = await applicationResponse.json().catch(() => ({}));
      if (!applicationResponse.ok || result.success !== true) throw new Error(result.error || 'Your application could not be submitted. Please retry.');
      setReceipt({ referenceCode: result.referenceCode, message: result.message, emailSent: result.emailSent === true });
      setCv(null);
      setConsent(false);
      setForm(emptyForm);
    } catch (submitError) {
      setError(friendlyError(submitError, 'Your application could not be submitted. Please retry.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen w-full min-w-0 overflow-x-hidden bg-[linear-gradient(145deg,#f3fbf8_0%,#eff8fc_54%,#f8fbfd_100%)] text-[#16364b]">
      <header className="sticky top-0 z-30 border-b border-white/80 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between px-3 sm:px-7">
          <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-3" aria-label="MatMove home">
            <img src="/logo.jpg" alt="MatMove" className="h-11 w-auto object-contain" />
            <span className="hidden text-[10px] font-extrabold uppercase tracking-[.18em] text-emerald-800 sm:block">Movement Made Easy.</span>
          </Link>
          <Link to="/" className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2.5 text-xs font-bold text-[#176184] sm:px-3 sm:text-sm transition hover:bg-sky-50">
            <ArrowLeft size={16}/> Back to MatMove
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full min-w-0 max-w-7xl px-4 pb-16 pt-8 sm:px-7 sm:pb-20 sm:pt-12 lg:pt-16">
        <section className="relative overflow-hidden rounded-[1.5rem] border border-white bg-white/75 px-5 py-8 shadow-[0_28px_80px_rgba(18,69,93,.09)] backdrop-blur-xl sm:rounded-[2rem] sm:px-10 sm:py-12 lg:px-14 lg:py-14">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-sky-200/60 blur-3xl"/>
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 right-1/3 h-64 w-64 rounded-full bg-emerald-200/60 blur-3xl"/>
          <div className="relative max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-2 text-[10px] font-black uppercase tracking-[.18em] text-emerald-800"><Briefcase size={14}/> Careers at MatMove</span>
            <h1 className="mt-6 text-[clamp(2rem,7.5vw,3.75rem)] font-black leading-[1.04] tracking-[-.05em] text-[#16364b] sm:text-6xl">Build what moves <span className="text-[#0f9f75]">Sierra Leone</span> forward.</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-[#5d7485] sm:text-lg">Help shape easier movement for people and businesses. We are building our team in Freetown and welcome applications from people ready to make a practical difference.</p>
            <div className="mt-7 flex flex-wrap gap-3 text-xs font-bold text-[#436276]">
              <span className="inline-flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2.5"><MapPin size={15} className="text-sky-600"/> Freetown, Sierra Leone</span>
              <span className="rounded-xl bg-emerald-50 px-3 py-2.5">Full-time positions</span>
              <span className="rounded-xl bg-sky-50 px-3 py-2.5">Salary discussed with shortlisted candidates</span>
            </div>
          </div>
        </section>

        <section className="mt-12">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[.2em] text-emerald-700">Open opportunities</p>
              <h2 className="mt-2 text-2xl font-black tracking-tight text-[#16364b] sm:text-3xl">Find your next move.</h2>
            </div>
            <p className="text-sm text-[#6d8190]">All positions are full-time and based in Freetown. Applicants should be able to work from Sierra Leone.</p>
          </div>
          {loading && <p className="rounded-2xl bg-white/80 p-6 text-sm text-slate-600">Loading open positions…</p>}
          {loadError && <p role="alert" className="rounded-2xl border border-red-100 bg-white p-5 text-sm text-red-700">{loadError}</p>}
          {!loading && !loadError && vacancies.length === 0 && <p className="rounded-2xl bg-white/80 p-6 text-sm text-[#5d7485]">There are no open vacancies at the moment. Please check back soon.</p>}
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {vacancies.map(vacancy => (
              <article key={vacancy.id} className="flex h-full flex-col rounded-[1.6rem] border border-white bg-white/85 p-6 shadow-[0_14px_42px_rgba(18,69,93,.065)]">
                <div className="flex items-start justify-between gap-3">
                  <span className="rounded-xl bg-sky-50 p-3 text-sky-700"><Briefcase size={21}/></span>
                  <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">{vacancy.employment_type}</span>
                </div>
                <h3 className="mt-5 text-xl font-black text-[#16364b]">{vacancy.title}</h3>
                <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-[#6b8190]"><MapPin size={14}/> {vacancy.location}</p>
                <p className="mt-4 flex-1 text-sm leading-6 text-[#5d7485]">{vacancy.summary}</p>
                <button type="button" onClick={() => chooseVacancy(vacancy.id)} className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#087b5a] px-4 text-sm font-extrabold text-white shadow-[0_8px_22px_rgba(8,123,90,.16)] transition hover:bg-[#06694d]">
                  View role & apply <ArrowRight size={16}/>
                </button>
              </article>
            ))}
          </div>
        </section>

        {selected && (
          <section className="mt-10 grid min-w-0 scroll-mt-24 gap-5 sm:mt-12 xl:grid-cols-[.92fr_1.08fr]" id="apply" ref={formRef}>
            <article className="min-w-0 rounded-[1.5rem] border border-white bg-white/85 p-5 shadow-[0_16px_48px_rgba(18,69,93,.07)] sm:rounded-[1.7rem] sm:p-8">
              <p className="text-[10px] font-black uppercase tracking-[.18em] text-emerald-700">Role details</p>
              <h2 className="mt-3 text-2xl font-black tracking-tight text-[#16364b]">{selected.title}</h2>
              <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold text-[#607a8b]">
                <span className="rounded-lg bg-sky-50 px-3 py-2">{selected.employment_type}</span>
                <span className="rounded-lg bg-sky-50 px-3 py-2">{selected.location}</span>
                {formatClosing(selected.closing_at) && <span className="rounded-lg bg-amber-50 px-3 py-2">Closes {formatClosing(selected.closing_at)}</span>}
              </div>
              <p className="mt-5 text-sm leading-7 text-[#5d7485]">{selected.description}</p>
              <h3 className="mt-7 text-sm font-black text-[#16364b]">What you will do</h3>
              <ul className="mt-3 space-y-2.5 text-sm leading-6 text-[#5d7485]">
                {selected.responsibilities?.map((item,index) => <li key={index} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600"/><span>{item}</span></li>)}
              </ul>
              <h3 className="mt-7 text-sm font-black text-[#16364b]">What we are looking for</h3>
              <ul className="mt-3 space-y-2.5 text-sm leading-6 text-[#5d7485]">
                {selected.qualifications?.map((item,index) => <li key={index} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-600"/><span>{item}</span></li>)}
              </ul>
              {!!selected.preferred_qualifications?.length && (
                <>
                  <h3 className="mt-7 text-sm font-black text-[#16364b]">Additional experience that is helpful</h3>
                  <ul className="mt-3 space-y-2.5 text-sm leading-6 text-[#5d7485]">{selected.preferred_qualifications.map((item,index)=><li key={index} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-600"/><span>{item}</span></li>)}</ul>
                </>
              )}
              <p className="mt-7 rounded-xl bg-[#f1f8fb] p-4 text-xs leading-5 text-[#5d7485]">{selected.salary_note}</p>
            </article>

            <article className="min-w-0 rounded-[1.5rem] border border-white bg-white/90 p-5 shadow-[0_16px_48px_rgba(18,69,93,.07)] sm:rounded-[1.7rem] sm:p-8">
              {receipt ? (
                <div className="flex min-h-[430px] flex-col items-center justify-center text-center">
                  <span className="grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><CheckCircle2 size={34}/></span>
                  <h2 className="mt-6 text-2xl font-black text-[#16364b]">Application received</h2>
                  <p className="mt-3 max-w-sm text-sm leading-6 text-[#607a8b]">{receipt.message}</p>
                  {!receipt.emailSent && <p className="mt-3 max-w-sm text-xs leading-5 text-amber-700">We could not send the confirmation email automatically. Please keep your reference number for future enquiries.</p>}
                  <p className="mt-5 text-xs font-bold uppercase tracking-wider text-[#607a8b]">Your reference number</p>
                  <p className="mt-2 rounded-xl bg-sky-50 px-5 py-3 text-xl font-black tracking-widest text-sky-800">{receipt.referenceCode}</p>
                  <button type="button" onClick={() => { setReceipt(null); setError(''); }} className="mt-7 min-h-11 rounded-xl border border-sky-100 px-5 text-sm font-bold text-sky-800 hover:bg-sky-50">Return to Careers</button>
                </div>
              ) : (
                <>
                  <p className="text-[10px] font-black uppercase tracking-[.18em] text-emerald-700">Apply to MatMove</p>
                  <h2 className="mt-3 text-2xl font-black tracking-tight text-[#16364b]">Send your application.</h2>
                  <p className="mt-2 text-sm leading-6 text-[#6b8190]">Complete the form and attach your CV. Required fields are marked.</p>
                  {error && <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
                  <form className="mt-6 space-y-4" onSubmit={submit}>
                    <label className="sr-only">Leave this field blank<input tabIndex={-1} autoComplete="off" value={form.website} onChange={event=>update('website',event.target.value)} className="hidden" /></label>
                    <label className="block text-xs font-bold text-[#35546a]">Position applied for
                      <select value={selected.id} onChange={event=>setSelectedId(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm">
                        {vacancies.map(vacancy=><option key={vacancy.id} value={vacancy.id}>{vacancy.title}</option>)}
                      </select>
                    </label>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#35546a]">Full name *
                        <input required maxLength={120} value={form.fullName} onChange={event=>update('fullName',event.target.value)} autoComplete="name" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                      <label className="block text-xs font-bold text-[#35546a]">Email address *
                        <input required type="email" maxLength={254} value={form.email} onChange={event=>update('email',event.target.value)} autoComplete="email" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#35546a]">Phone number *
                        <input required type="tel" maxLength={40} value={form.phone} onChange={event=>update('phone',event.target.value)} placeholder="+232 ..." autoComplete="tel" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                      <label className="block text-xs font-bold text-[#35546a]">Years of relevant experience *
                        <input required type="number" min={0} max={60} step={1} value={form.yearsExperience} onChange={event=>update('yearsExperience',event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#35546a]">Country of residence *
                        <input required maxLength={100} value={form.country} onChange={event=>update('country',event.target.value)} autoComplete="country-name" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                      <label className="block text-xs font-bold text-[#35546a]">City / town *
                        <input required maxLength={100} value={form.city} onChange={event=>update('city',event.target.value)} autoComplete="address-level2" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                    </div>
                    <label className="block text-xs font-bold text-[#35546a]">Current role (optional)
                      <input maxLength={160} value={form.currentRole} onChange={event=>update('currentRole',event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                    </label>
                    <label className="block text-xs font-bold text-[#35546a]">Education / professional training *
                      <input required maxLength={500} value={form.education} onChange={event=>update('education',event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                    </label>
                    <label className="block text-xs font-bold text-[#35546a]">Why are you interested in this position? *
                      <textarea required minLength={30} maxLength={5000} rows={5} value={form.motivation} onChange={event=>update('motivation',event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-base sm:text-sm leading-6"/>
                    </label>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#35546a]">LinkedIn profile (optional)
                        <input type="url" maxLength={500} value={form.linkedinUrl} onChange={event=>update('linkedinUrl',event.target.value)} placeholder="https://" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                      <label className="block text-xs font-bold text-[#35546a]">Portfolio / website (optional)
                        <input type="url" maxLength={500} value={form.portfolioUrl} onChange={event=>update('portfolioUrl',event.target.value)} placeholder="https://" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm"/>
                      </label>
                    </div>
                    <label className="block text-xs font-bold text-[#35546a]">Upload your CV *
                      <span className="mt-2 flex min-h-[76px] cursor-pointer items-center gap-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/60 px-4 py-3 transition hover:bg-sky-50">
                        <UploadCloud size={23} className="shrink-0 text-sky-700"/>
                        <span className="min-w-0 flex-1"><b className="block truncate text-sm text-[#35546a]">{cv?.name || 'Choose your CV'}</b><small className="mt-1 block font-medium text-[#728a98]">PDF, DOC or DOCX · Maximum 10 MB</small></span>
                        <FileText size={18} className="shrink-0 text-sky-700"/>
                        <input className="sr-only" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={selectCv}/>
                      </span>
                    </label>
                    <label className="flex items-start gap-3 rounded-xl bg-[#f3f8fa] p-4 text-xs leading-5 text-[#5d7485]">
                      <input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700"/>
                      <span>I agree that MatMove may use the information and CV I submit to assess this job application and contact me about the recruitment process. *</span>
                    </label>
                    <button type="submit" disabled={busy} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#087b5a] px-5 text-sm font-extrabold text-white shadow-[0_8px_22px_rgba(8,123,90,.17)] transition hover:bg-[#06694d] disabled:cursor-not-allowed disabled:opacity-60">
                      {busy ? 'Submitting application…' : 'Submit application'} <ArrowRight size={17}/>
                    </button>
                    <p className="text-center text-[11px] leading-5 text-[#8193a0]">Your CV is stored privately and is only available to authorised MatMove recruitment staff.</p>
                  </form>
                </>
              )}
            </article>
          </section>
        )}
        <footer className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-white/80 pt-6 text-xs text-[#79909e]">
          <span>MatMove · Movement Made Easy.</span>
          <Link to="/" className="font-bold text-sky-800 hover:text-sky-600">Return to MatMove <ArrowRight size={13} className="inline"/></Link>
        </footer>
      </div>
    </main>
  );
}
