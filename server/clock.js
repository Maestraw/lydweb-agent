// Only on this computer: does what Google's clock does in the cloud, because the emulators do not. Started by npm start.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8115';
const { fire } = await import('./fire.js'), { morning, sendDue, sendInvoices } = await import('./daily.js'), { today } = await import('./util.js');
const { fs } = fire({ projectId: 'demo-lydweb-agent' }), wait = (ms) => new Promise((r) => setTimeout(r, ms)), up = () => fetch('http://127.0.0.1:8115/').then((r) => r.ok, () => false);
for (let day = ''; ;) {
  if (await up()) try { if (day !== today()) { await morning({ fs }); day = today(); } await sendDue({ fs }); await sendInvoices({ fs }); } catch (e) { console.error('clock', e.message); }
  await wait(30000);
}
