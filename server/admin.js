// Makes the admin account, or gives it a new password. The password is read from the input, so it is in no file and no list of
// programs:   read -rs P && printf %s "$P" | node server/admin.js 0771234567 "Name"
// On this computer it needs the emulators' addresses (see start.sh); for the live project, GOOGLE_CLOUD_PROJECT and a sign-in,
// and DATABASE=lydweb-test as well for the test server in the cloud.
import { fire } from './fire.js';
import { createAuth } from './auth.js';
import { phone } from './util.js';
const [login, name = 'Admin'] = process.argv.slice(2); let password = ''; for await (const c of process.stdin) password += c;
if (!login || !process.env.GOOGLE_CLOUD_PROJECT) { console.error('Usage: GOOGLE_CLOUD_PROJECT=... node server/admin.js <phone or email> [name], with the password as input'); process.exit(1); }
const { fs, auth } = fire({ projectId: process.env.GOOGLE_CLOUD_PROJECT, db: process.env.DATABASE });
console.log(await createAuth({ auth, fs, webKey: () => '', space: process.env.DATABASE ? 'test' : '' }).admin({ login, password: password.replace(/\r?\n$/, ''), name }));
// Invoices go out from the admin's own WhatsApp number, once it is linked. It can be changed under Settings.
if (!login.includes('@')) { const s = fs.collection('agentOffice').doc('settings'); if (!(await s.get()).data()?.sender) await s.set({ sender: phone(login) }, { merge: true }); }
process.exit(0);
