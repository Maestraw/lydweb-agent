// The Cloud Functions. agent: the portal's address. agentAnswer: wakes up for each message. agentSweep: every minute, chats left
// behind reminders whose time has come and Lydweb's own invoices. agentMorning: gives the reminders their times, makes the invoices.
import { onRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret, defineString } from 'firebase-functions/params';
import { fire } from './fire.js';
import { createApp } from './app.js';
import { answer, sweep } from './answer.js';
import { morning, sendDue, sendInvoices } from './daily.js';
import { gemini } from './brain.js';
import { pretend } from './pretend.js';

const key = defineSecret('GEMINI_API_KEY'), webKey = defineString('WEB_API_KEY'), local = process.env.FUNCTIONS_EMULATOR === 'true';
const pages = ['http://localhost', 'https://localhost', ...(local ? ['http://localhost:4370', 'http://localhost:5173'] : ['https://lydweb-agent.web.app', 'https://lydweb-agent.firebaseapp.com'])]; // the first two are the Android app
// Google's timer does not exist in Johannesburg, so the two jobs it starts run in Belgium.
const region = 'africa-south1', timed = 'europe-west1', serviceAccount = `lydweb-products@${process.env.GCLOUD_PROJECT}.iam.gserviceaccount.com`;
const model = local && process.env.PRETEND_MODEL ? pretend() : gemini(() => key.value());
let app;
export const agent = onRequest({ region, serviceAccount, secrets: [key], memory: '512MiB', concurrency: 40, maxInstances: 10, timeoutSeconds: 120, invoker: 'public' }, (req, res) => { app ??= createApp({ ...fire(), model, webKey: () => webKey.value(), pages }); return app(req, res); });
// One server answers up to 80 chats at the same time, because it mostly waits for the model. 20 servers (what Google allows a new project): 1,600 chats at once.
export const agentAnswer = onDocumentWritten({ document: 'agentWaiting/{id}', region, serviceAccount, secrets: [key], memory: '512MiB', concurrency: 80, maxInstances: 20, timeoutSeconds: 300 }, async (e) => {
  const w = e.data?.after?.data();
  if (w && !w.failed) await answer({ fs: fire().fs, model }, w.shop, w.chat);
});
export const agentSweep = onSchedule({ schedule: 'every 1 minutes', region: timed, serviceAccount, secrets: [key], memory: '512MiB', maxInstances: 1, timeoutSeconds: 300 }, async () => { const { fs } = fire(); await Promise.all([sweep({ fs, model }), sendDue({ fs }), sendInvoices({ fs })]); });
export const agentMorning = onSchedule({ schedule: '5 5 * * *', retryCount: 3, timeZone: 'Africa/Harare', region: timed, serviceAccount, memory: '512MiB', maxInstances: 1, timeoutSeconds: 540 }, () => morning({ fs: fire().fs }).then(() => undefined));
