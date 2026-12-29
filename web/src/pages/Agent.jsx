import { useEffect, useRef, useState } from 'react';
import { Box, Paper, TextField, Button, Stack, Alert, Tabs, Tab, Switch, IconButton, Chip } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import QRCode from 'qrcode';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Tone, Form, useToast, Empty } from '../components/kit.jsx';
import { About } from '../components/parts.jsx';
import { Bubble } from './Chats.jsx';
import { api, useLoad } from '../api.js';
import { useApp } from '../ctx.js';
import { C } from '../theme.js';

function Qr({ text }) { const [src, set] = useState(''); useEffect(() => { QRCode.toDataURL(text, { width: 280, margin: 2 }).then(set); }, [text]); return src ? <img src={src} width={280} height={280} alt="QR code to link WhatsApp" /> : null; }

function Link() {
  const { shop, reload } = useApp(), [fast, setFast] = useState(true), q = useLoad('/link', fast ? 2000 : 10000), toast = useToast(), [phone, setPhone] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [asked, setAsked] = useState(0), state = q.data?.state;
  useEffect(() => { setFast(state === 'starting' || state === 'scan'); if (state === 'starting') setAsked((a) => a || Date.now()); else setAsked(0); if (state) reload(); }, [state]); // eslint-disable-line
  const act = async (fn) => { setBusy(true); try { await fn(); q.reload(); setFast(true); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); setSure(false); } };
  return (
    <Paper sx={{ p: { xs: 2, sm: 3 } }}><Show q={q}>{(l) => (
      l.state === 'on' || l.state === 'away' ? <Stack spacing={2}>
        <Typography fontWeight={600}><Tone tone={l.state === 'on' ? 'ok' : 'warn'}>{l.state === 'on' ? 'Linked' : 'Connecting again…'}</Tone> {l.phone}</Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><Switch checked={shop.on} disabled={busy} slotProps={{ input: { 'aria-label': 'The agent answers customers' } }} onChange={(e) => { const on = e.target.checked; act(async () => { await api('/shop', { on }, 'PUT'); await reload(); toast(on ? 'The agent now answers your customers' : 'The agent is off. Chats still show here.'); }); }} /><Box><Typography fontWeight={600}>{shop.on ? 'The agent answers customers' : 'The agent is off'}</Typography><Typography variant="body2" color="text.secondary">{shop.on ? 'Write in a chat yourself, here or on your phone, and it keeps quiet there for a few hours.' : 'Try it out first, then switch it on.'}</Typography></Box></Box>
        <Box>{sure ? <Button color="error" variant="contained" disabled={busy} onClick={() => act(() => api('/link', undefined, 'DELETE'))}>Yes, unlink this WhatsApp</Button> : <Button color="error" onClick={() => setSure(true)}>Unlink</Button>}</Box>
      </Stack> : l.state === 'scan' ? <Stack spacing={1.5} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
        {l.code ? <><Typography fontWeight={600}>Type this code on your phone</Typography><Typography fontSize={34} fontWeight={800} sx={{ letterSpacing: 4, fontFamily: 'monospace' }}>{l.code.slice(0, 4)}-{l.code.slice(4)}</Typography><Typography>WhatsApp, Settings, Linked devices, Link a device, <b>Link with phone number instead</b>.</Typography></>
          : l.qr && <><Typography fontWeight={600}>Scan this with the phone of your business</Typography><Typography>WhatsApp, Settings, Linked devices, <b>Link a device</b>.</Typography><Qr text={l.qr} /></>}
        <Box><Button disabled={busy} onClick={() => act(() => api('/link', undefined, 'DELETE'))}>Stop</Button></Box>
      </Stack> : l.state === 'starting' ? <Box><Typography>Getting a code from WhatsApp…</Typography>{asked > 0 && Date.now() - asked > 25000 && <Alert severity="warning" sx={{ mt: 2 }} action={<Button onClick={() => act(() => api('/link', undefined, 'DELETE'))}>Stop</Button>}>This is taking long. The WhatsApp connector may not be running.</Alert>}</Box> : <Stack spacing={2}>
        {l.error && <Alert severity="warning">{l.error}</Alert>}
        <Typography>Link the WhatsApp number your customers write to. It keeps working on your phone as before.</Typography>
        <Box><Button variant="contained" disabled={busy} onClick={() => act(() => api('/link', {}))}>Show the QR code</Button></Box>
        <Typography variant="body2" color="text.secondary">Reading this on the same phone? Then you cannot scan it. Get a code to type in instead:</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}><TextField label="WhatsApp number of the business" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="077…" sx={{ maxWidth: 320 }} /><Button variant="outlined" disabled={busy || !phone.trim()} onClick={() => act(() => api('/link', { phone }))}>Get a code</Button></Stack>
        <Alert severity="info">This uses WhatsApp Web, not WhatsApp's official service for companies. The agent only answers people who write to you, at a normal pace, but WhatsApp can still block a number. Use the business number, not your private one.</Alert>
      </Stack>)}</Show></Paper>
  );
}
function TryIt() {
  const { type } = useApp(), [text, setText] = useState(''), [r, setR] = useState(null), [mine, setMine] = useState(''), [busy, setBusy] = useState(false), [fresh, setFresh] = useState(true), toast = useToast(), box = useRef(null);
  const send = async (words) => { if (!words.trim() || busy) return; setBusy(true); setMine(words); setText(''); try { setR(await api('/try', { text: words, fresh })); setFresh(false); } catch (e) { toast(e.message, 'error'); setText(words); } finally { setBusy(false); setMine(''); } };
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [r, mine]);
  return (
    <Paper sx={{ overflow: 'hidden' }}>
      <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, borderBottom: `1px solid ${C.line}` }}><Typography variant="body2" color="text.secondary">Write as a customer. Nothing goes to WhatsApp.</Typography><Button size="small" onClick={() => { setR(null); setFresh(true); }}>Start again</Button></Box>
      <Box ref={box} sx={{ height: 380, overflowY: 'auto', p: 2, display: 'flex', flexDirection: 'column', gap: 1, bgcolor: C.bg }}>
        {!r && !mine && <Empty>Ask what your customers ask.</Empty>}{r?.messages.map((m) => <Bubble key={m.id} m={m} />)}{mine && <><Bubble m={{ who: 'customer', text: mine, at: Date.now() }} /><Typography variant="body2" color="text.secondary">Writing…</Typography></>}
        {r?.silent && <Alert severity="info">It takes this for a private chat and says nothing.</Alert>}{r?.needs && <Alert severity="warning">Your team would see: {r.needs}</Alert>}
      </Box>
      <Box sx={{ px: 2, pt: 1.5, display: 'flex', gap: 1, flexWrap: 'wrap' }}>{type.tryAsk.map((t) => <Chip key={t} label={t} onClick={() => send(t)} disabled={busy} variant="outlined" />)}</Box>
      <Box component="form" onSubmit={(e) => { e.preventDefault(); send(text); }} sx={{ p: 1.5, display: 'flex', gap: 1 }}><TextField value={text} onChange={(e) => setText(e.target.value)} placeholder="Write as a customer" slotProps={{ htmlInput: { 'aria-label': 'Write as a customer' } }} /><IconButton type="submit" color="primary" disabled={busy || !text.trim()} aria-label="Send"><SendIcon /></IconButton></Box>
    </Paper>
  );
}
function Knows() {
  const { shop, type, reload } = useApp(), pick = ({ name, about, address, hours, payment, extra, more, agent, faqs }) => ({ name, about, address, hours, payment, extra: extra ?? {}, more: more ?? '', agent, faqs: faqs ?? [] });
  return <Paper sx={{ p: { xs: 2, sm: 3 } }}><Form initial={pick(shop)} save={(f) => api('/shop', f, 'PUT')} onDone={reload}>{(f, set) => { const faq = (i, k) => (e) => set('faqs')(f.faqs.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x))); return <>
    <TextField label="Name of the agent" value={f.agent} onChange={set('agent')} helperText="Customers see it when they ask who they are talking to" /><About f={f} set={set} type={type} />
    <Typography fontWeight={600}>Questions people ask</Typography>
    {f.faqs.map((x, i) => <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '1fr 40px', gap: 1 }}><Stack spacing={1}><TextField label="Question" value={x.q} onChange={faq(i, 'q')} /><TextField label="Your answer" value={x.a} onChange={faq(i, 'a')} multiline /></Stack><IconButton aria-label="Remove question" onClick={() => set('faqs')(f.faqs.filter((_, n) => n !== i))}><DeleteIcon fontSize="small" /></IconButton></Box>)}
    <Box><Button onClick={() => set('faqs')([...f.faqs, { q: '', a: '' }])}>Add a question</Button></Box>
    <TextField label="Anything else it should know" value={f.more} onChange={set('more')} multiline minRows={3} /></>; }}</Form></Paper>;
}
export default function Agent({ arg }) {
  const { go } = useApp(), tab = ['whatsapp', 'try', 'knows'].includes(arg) ? arg : 'whatsapp';
  return <><PageHeader title="Agent" /><Tabs value={tab} onChange={(_, v) => go(`agent/${v}`)} sx={{ mb: 2 }}><Tab value="whatsapp" label="WhatsApp" /><Tab value="try" label="Try it" /><Tab value="knows" label="What it knows" /></Tabs><Box sx={{ maxWidth: 820 }}>{tab === 'whatsapp' ? <Link /> : tab === 'try' ? <TryIt /> : <Knows />}</Box></>;
}
