import { createCareerUploadHandler, createCareerApplicationHandler } from '../server/careers-public.js';

export const config = {
  maxDuration: 30,
  api: { bodyParser: { sizeLimit: '32kb' } },
};

const upload = createCareerUploadHandler();
const apply = createCareerApplicationHandler();

export default async function handler(req, res) {
  const action = req.query?.action ||
    new URL(req.url || '/api/careers', 'https://matmove.invalid').searchParams.get('action');

  if (action === 'upload') return upload(req, res);
  if (action === 'apply') return apply(req, res);

  res.setHeader('Cache-Control', 'no-store');
  return res.status(404).json({ error: 'Unknown Careers action.' });
}
