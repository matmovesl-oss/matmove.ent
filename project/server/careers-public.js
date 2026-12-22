import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';

const BUCKET = 'matmove-career-documents';
const MAX_CV_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = new Map([
  ['application/pdf', 'pdf'],
  ['application/msword', 'doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
]);

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function serverClient(env = process.env, factory = createClient) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  if (!url || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw failure(503, 'Careers application service is not configured.');
  }
  return factory(url, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function enforceRateLimit(client, req, scope, limit, windowSeconds, env, subject = '') {
  const forwarded = req.headers?.['x-forwarded-for'];
  const address = String(req.headers?.['x-real-ip'] || (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.socket?.remoteAddress || 'unknown')
    .split(',')[0].trim().slice(0, 160);
  const secret = env.CAREERS_RATE_LIMIT_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw failure(503, 'Careers application service is not configured.');
  const keyHash = createHmac('sha256', secret).update(scope + ':' + address + ':' + subject).digest('hex');
  const { data, error } = await client.rpc('matmove_career_consume_rate_limit', {
    p_key_hash: keyHash,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error || typeof data !== 'boolean') throw failure(503, 'The application service is temporarily unavailable. Please retry.');
  if (data !== true) throw failure(429, 'Too many attempts. Please try again later.');
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { throw failure(400, 'Invalid application request.'); }
  }
  return {};
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function fileExtension(fileName) {
  const match = /\.([a-z0-9]{2,5})$/i.exec(String(fileName || ''));
  return match?.[1]?.toLowerCase() || '';
}

function validHttpUrl(value) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch { return null; }
}

async function openVacancy(client, vacancyId) {
  const { data, error } = await client
    .from('matmove_career_vacancies')
    .select('id,slug,title,status,closing_at')
    .eq('id', vacancyId)
    .maybeSingle();
  if (error) throw failure(503, 'Unable to verify this vacancy. Please try again.');
  if (!data || data.status !== 'open' || (data.closing_at && Date.parse(data.closing_at) <= Date.now())) {
    throw failure(404, 'This vacancy is no longer accepting applications.');
  }
  return data;
}

export function validateCareerCvSignature(contentType, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return false;
  const prefix = [...bytes.slice(0, 8)];
  if (contentType === 'application/pdf') {
    return prefix.length >= 5 && prefix[0] === 0x25 && prefix[1] === 0x50 &&
      prefix[2] === 0x44 && prefix[3] === 0x46 && prefix[4] === 0x2d;
  }
  if (contentType === 'application/msword') {
    return prefix.length >= 8 &&
      [0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((value,index) => prefix[index] === value);
  }
  if (contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return prefix.length >= 4 && prefix[0] === 0x50 && prefix[1] === 0x4b &&
      prefix[2] === 0x03 && prefix[3] === 0x04;
  }
  return false;
}

export function validateCareerUploadInput(body) {
  if (cleanText(body.website, 200)) throw failure(400, 'Invalid application request.');
  const vacancyId = cleanText(body.vacancyId, 80);
  const fileName = cleanText(body.fileName, 180);
  const contentType = cleanText(body.contentType, 120).toLowerCase();
  const size = Number(body.size);
  const extension = fileExtension(fileName);
  if (!/^[0-9a-f-]{36}$/i.test(vacancyId)) throw failure(400, 'Select a valid vacancy.');
  if (!fileName || !ACCEPTED_TYPES.has(contentType) || extension !== ACCEPTED_TYPES.get(contentType)) {
    throw failure(400, 'Upload your CV as a PDF, DOC or DOCX file.');
  }
  if (!Number.isInteger(size) || size < 1 || size > MAX_CV_BYTES) {
    throw failure(400, 'Your CV must be no larger than 10 MB.');
  }
  return { vacancyId, fileName, contentType, size, extension };
}

export function validateCareerApplicationInput(body) {
  if (cleanText(body.website, 200)) throw failure(400, 'Invalid application request.');
  const vacancyId = cleanText(body.vacancyId, 80);
  const fullName = cleanText(body.fullName, 120);
  const email = cleanText(body.email, 254).toLowerCase();
  const phone = cleanText(body.phone, 40);
  const country = cleanText(body.country, 100);
  const city = cleanText(body.city, 100);
  const yearsExperience = Number(body.yearsExperience);
  const education = cleanText(body.education, 500);
  const currentRole = cleanText(body.currentRole, 160) || null;
  const motivation = cleanText(body.motivation, 5000);
  const linkedinUrl = body.linkedinUrl ? validHttpUrl(cleanText(body.linkedinUrl, 500)) : null;
  const portfolioUrl = body.portfolioUrl ? validHttpUrl(cleanText(body.portfolioUrl, 500)) : null;
  const cvPath = cleanText(body.cvPath, 300);
  const cvFileName = cleanText(body.cvFileName, 180);
  const cvContentType = cleanText(body.cvContentType, 120).toLowerCase();
  const cvSize = Number(body.cvSize);
  if (!/^[0-9a-f-]{36}$/i.test(vacancyId)) throw failure(400, 'Select a valid vacancy.');
  if (fullName.length < 2) throw failure(400, 'Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw failure(400, 'Enter a valid email address.');
  if (phone.length < 5) throw failure(400, 'Enter a valid international phone number.');
  if (country.length < 2 || city.length < 2) throw failure(400, 'Enter your country and city of residence.');
  if (!Number.isInteger(yearsExperience) || yearsExperience < 0 || yearsExperience > 60) throw failure(400, 'Enter your years of relevant experience.');
  if (education.length < 2) throw failure(400, 'Enter your education or professional training.');
  if (motivation.length < 30) throw failure(400, 'Please tell us why you are applying (at least 30 characters).');
  if ((body.linkedinUrl && !linkedinUrl) || (body.portfolioUrl && !portfolioUrl)) throw failure(400, 'Enter a valid website link using http or https.');
  if (typeof body.consent !== 'boolean' || body.consent !== true) throw failure(400, 'Please confirm the application privacy notice.');
  const extension = fileExtension(cvFileName);
  if (!ACCEPTED_TYPES.has(cvContentType) || extension !== ACCEPTED_TYPES.get(cvContentType)) throw failure(400, 'Upload your CV as a PDF, DOC or DOCX file.');
  if (!Number.isInteger(cvSize) || cvSize < 1 || cvSize > MAX_CV_BYTES) throw failure(400, 'Your CV must be no larger than 10 MB.');
  const prefix = `incoming/${vacancyId}/`;
  if (!cvPath.startsWith(prefix) || cvPath.includes('..') || !/^[\w/-]+\.(pdf|doc|docx)$/i.test(cvPath)) {
    throw failure(400, 'The CV upload could not be verified. Please upload it again.');
  }
  return {
    vacancyId, fullName, email, phone, country, city, yearsExperience,
    education, currentRole, motivation, linkedinUrl, portfolioUrl,
    cvPath, cvFileName, cvContentType, cvSize,
  };
}

async function verifyUploadedCv(client, input) {
  const folder = `incoming/${input.vacancyId}`;
  const name = input.cvPath.slice(folder.length + 1);
  const { data, error } = await client.storage.from(BUCKET).list(folder, {
    limit: 100,
    search: name,
  });
  if (error) throw failure(503, 'The uploaded CV could not be verified. Please retry.');
  const file = (data || []).find(item => item.name === name);
  const actualSize = Number(file?.metadata?.size);
  const actualType = String(file?.metadata?.mimetype || '').toLowerCase();
  if (!file || !Number.isInteger(actualSize) || actualSize !== input.cvSize || actualSize > MAX_CV_BYTES ||
      (actualType && actualType !== input.cvContentType)) {
    throw failure(400, 'Your CV upload is incomplete or does not match the selected file. Please upload it again.');
  }
  const { data: uploadedFile, error: downloadError } = await client.storage.from(BUCKET).download(input.cvPath);
  if (downloadError || !uploadedFile) throw failure(503, 'The uploaded CV could not be verified. Please retry.');
  const signatureBytes = new Uint8Array(await uploadedFile.arrayBuffer()).slice(0, 8);
  if (!validateCareerCvSignature(input.cvContentType, signatureBytes)) {
    throw failure(400, 'The CV content does not match its file type. Please upload a valid PDF, DOC or DOCX file.');
  }
}

export function createCareerUploadHandler({ env = process.env, clientFactory = createClient } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    try {
      const body = parseBody(req);
      const input = validateCareerUploadInput(body);
      const client = serverClient(env, clientFactory);
      await enforceRateLimit(client, req, 'cv-upload', 12, 3600, env);
      const vacancy = await openVacancy(client, input.vacancyId);
      const path = `incoming/${input.vacancyId}/${randomUUID()}.${input.extension}`;
      const { data, error } = await client.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
      if (error || !data?.token) throw failure(503, 'Secure CV upload could not be started. Please retry.');
      return res.status(200).json({ path, token: data.token, bucket: BUCKET });
    } catch (error) {
      return res.status(error.status || 503).json({
        error: error.status ? error.message : 'MatMove could not start the secure CV upload. Please retry.',
      });
    }
  };
}


export async function sendCareerConfirmationEmail(
  { email, fullName, vacancyTitle, referenceCode, applicationId },
  env = process.env,
  fetchImpl = globalThis.fetch
) {
  const apiKey = cleanText(env.RESEND_API_KEY, 512);
  const from = cleanText(env.CAREERS_FROM_EMAIL || env.RESEND_FROM_EMAIL, 254);
  if (!apiKey || !from || typeof fetchImpl !== 'function') return false;

  const text = [
    `Hello ${fullName},`,
    '',
    'Thank you for applying to join MatMove. We have received your application.',
    '',
    `Position: ${vacancyTitle}`,
    `Application reference: ${referenceCode}`,
    '',
    'Our recruitment team will review your application. Please keep this reference number and include it in any follow-up enquiry.',
    '',
    'MatMove Careers',
    'Freetown, Sierra Leone',
    'https://matmove.space/careers',
  ].join('\n');

  try {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `matmove-careers-${applicationId}`,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `MatMove has received your application — ${referenceCode}`,
        text,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;
    const result = await response.json().catch(() => null);
    return Boolean(result && typeof result.id === 'string' && result.id.length > 0);
  } catch {
    // The application is already safely stored; email delivery must never undo it.
    return false;
  }
}

export function createCareerApplicationHandler({ env = process.env, clientFactory = createClient, fetchImpl = globalThis.fetch } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    let cleanupClient;
    let uploadedPath = '';
    let applicationSaved = false;
    try {
      const input = validateCareerApplicationInput(parseBody(req));
      uploadedPath = input.cvPath;
      const client = serverClient(env, clientFactory);
      cleanupClient = client;
      await enforceRateLimit(client, req, 'application-ip', 6, 86400, env);
      await enforceRateLimit(client, req, 'application-email', 3, 86400, env, input.email);
      const vacancy = await openVacancy(client, input.vacancyId);
      await verifyUploadedCv(client, input);
      const { data, error } = await client
        .from('matmove_career_applications')
        .insert({
          vacancy_id: input.vacancyId,
          full_name: input.fullName,
          email: input.email,
          phone: input.phone,
          country: input.country,
          city: input.city,
          years_experience: input.yearsExperience,
          education: input.education,
          current_position: input.currentRole,
          motivation: input.motivation,
          linkedin_url: input.linkedinUrl,
          portfolio_url: input.portfolioUrl,
          cv_storage_path: input.cvPath,
          cv_file_name: input.cvFileName,
          cv_content_type: input.cvContentType,
          cv_size_bytes: input.cvSize,
          consent_at: new Date().toISOString(),
        })
        .select('id,reference_code')
        .single();
      if (error) {
        if (error.code === '23505') throw failure(409, 'An application has already been submitted for this role using that email address.');
        if (error.code === '23503') throw failure(404, 'This vacancy is no longer available.');
        throw failure(503, 'Your application could not be saved. Please try again.');
      }
      applicationSaved = true;
      await client.from('matmove_career_application_events').insert({
        application_id: data.id,
        event_type: 'status_change',
        previous_status: null,
        new_status: 'new',
        note: 'Application submitted by candidate.',
      });
      const emailSent = await sendCareerConfirmationEmail({
        email: input.email,
        fullName: input.fullName,
        vacancyTitle: vacancy.title,
        referenceCode: data.reference_code,
        applicationId: data.id,
      }, env, fetchImpl);
      return res.status(201).json({
        success: true,
        referenceCode: data.reference_code,
        emailSent,
        message: emailSent
          ? 'Your application has been received. A confirmation email has been sent to your address.'
          : 'Your application has been received. Keep your reference number for future enquiries.',
      });
    } catch (error) {
      if (cleanupClient && uploadedPath && !applicationSaved) {
        try { await cleanupClient.storage.from(BUCKET).remove([uploadedPath]); } catch { /* Failed applications must not expose or retain an orphan CV. */ }
      }
      return res.status(error.status || 503).json({
        error: error.status ? error.message : 'MatMove could not submit your application. Please retry.',
      });
    }
  };
}
