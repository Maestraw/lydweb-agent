// The one part that is always on: it holds the WhatsApp links. Everything else is Cloud Functions.
// Run it with .env (npm start). Several may run at once, on different computers.
import pino from 'pino';
import { createServer } from 'node:http';
import { fire } from '../server/fire.js';
import { locker } from './sessions.js';
import { startWorker } from './worker.js';

const local = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const { fs } = fire({ projectId: process.env.GOOGLE_CLOUD_PROJECT, db: process.env.DATABASE });
// Baileys writes keys and messages in its own log, so that one is off.
const worker = startWorker({ fs, locks: locker(process.env.SESSION_KEY), logger: pino({ level: 'silent' }), most: Number(process.env.MOST_LINKS) || 150 });
process.on('unhandledRejection', (e) => console.error('unexpected', e?.message ?? e)); // keep everybody else's link
await worker.begin;
console.log(`Ready to hold WhatsApp links${local ? ' (on this computer, with the emulators)' : ''}.`);
// For Google: is it alive?
if (process.env.PORT) createServer((_q, r) => r.end('ok')).listen(Number(process.env.PORT));
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, async () => { console.log('Letting go of the links…'); setTimeout(() => process.exit(1), 8000).unref(); await worker.stop().catch(console.error); process.exit(0); });
