// Try the UI without a Supabase project:  npm run dev:mock   (admin@example.test / Passw0rd!)
import { startMock } from './mock-supabase.mjs';
await startMock(54321);
process.env.SUPABASE_URL = 'http://localhost:54321'; process.env.SUPABASE_ANON_KEY = 'mock-anon-key';
console.log('Mock Supabase on :54321  |  admin: admin@example.test  non-admin: client@example.test  password: Passw0rd!  (fake data, testing only)');
await import('../server.mjs');
