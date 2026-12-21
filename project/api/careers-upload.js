import { createCareerUploadHandler } from '../server/careers-public.js';
export const config = { maxDuration: 30, api: { bodyParser: { sizeLimit: '32kb' } } };
export default createCareerUploadHandler();
