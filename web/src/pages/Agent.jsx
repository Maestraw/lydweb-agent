import { useEffect, useRef, useState } from 'react';
import { Box, Paper, TextField, Button, Stack, Alert, Tabs, Tab, Switch, IconButton, Chip, useMediaQuery } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import QRCode from 'qrcode';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Tone, Form, useToast, Empty } from '../components/kit.jsx';
import { About, Takeover } from '../components/parts.jsx';
import { Bubble } from './Chats.jsx';
import { api, useLoad } from '../api.js';
import { inApp } from '../phone.js';
import { useApp } from '../ctx.js';
import { C } from '../theme.js';

function Qr({ text }) { const [src, set] = useState(''); useEffect(() => { QRCode.toDataURL(text, { width: 280, margin: 2 }).then(set); }, [text]); return src ? <img src={src} width={280} height={280} alt="QR code to link WhatsApp" /> : null; }

const wide = { xs: 'column', sm: 'row' };
/** Two ways to start: scan, or type a code. On a phone the code comes first: nobody can scan their own screen. */
function Start({ start, busy }) {
  const [phone, setPhone] = useState(''), small = useMediaQuery('(max-width:900px)'), typed = inApp || small;
  const scan = <Box><Button variant={typed ? 'text' : 'contained'} disabled={busy} onClick={() => start({})}>Show the QR code</Button></Box>;
  return <>
    {!typed && scan}
    <Typography variant="body2" color="text.secondary">{typed ? 'Get a code, then type it into WhatsApp on the phone that has this number. It can be this phone.' : 'Reading this on the same phone? Then you cannot scan it. Get a code to type in instead:'}</Typography>
    <Stack direction={wide} spacing={1}><TextField label="WhatsApp number of the business" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="077…" sx={{ maxWidth: 320 }} /><Button variant={typed ? 'contained' : 'outlined'} disabled={busy || !phone.trim()} onClick={() => start({ phone })}>Get a code</Button></Stack>
    {typed && <><Typography variant="body2" color="text.secondary">Is WhatsApp on another phone? Then you can scan instead:</Typography>{scan}</>}
  </>;
}
const NameField = (p) => <TextField label="Name of this number" placeholder="Avondale shop" helperText="Your team and the agent see it. Customers do not." slotProps={{ htmlInput: { maxLength: 40 } }} sx={{ maxWidth: 420 }} {...p} />;
function Number({ l, main, many, act, busy }) {
  const [sure, setSure] = useState(false), [name, setName] = useState(null), [asked, setAsked] = useState(0), path = `/links/${l.id}`, stop = () => act(() => api(path, undefined, 'DELETE')), title = l.name || l.phone || 'New number';
  useEffect(() => { setAsked(l.state === 'starting' ? Date.now() : 0); }, [l.state]);
  return (
    <Paper component="section" aria-label={title} sx={{ p: { xs: 2, sm: 3 } }}><Stack spacing={1.5}>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'baseline' }}><Typography fontWeight={700}>{title}</Typography>{l.name && l.phone && <Typography color="text.secondary">{l.phone}</Typography>}
        <Tone tone={l.state === 'on' ? 'ok' : 'warn'}>{{ on: 'Linked', away: 'Connecting again…', scan: 'Waiting for your phone', starting: 'Starting…' }[l.state] ?? 'Not linked'}</Tone>{many && main && <Chip size="small" label="Main number" />}</Box>
      {(l.state === 'on' || l.state === 'away') && (name !== null ? <Stack direction={wide} spacing={1} alignItems="flex-start"><NameField value={name} onChange={(e) => setName(e.target.value)} autoFocus /><Button variant="contained" disabled={busy} onClick={() => act(async () => { await api(path, { name }, 'PUT'); setName(null); })}>Save</Button><Button onClick={() => setName(null)}>Cancel</Button></Stack>
        : <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}><Button onClick={() => setName(l.name)}>{l.name ? 'Rename' : 'Give it a name'}</Button>{many && !main && <Button disabled={busy} onClick={() => act(() => api(path, { main: true }, 'PUT'))}>Make it the main number</Button>}
          {sure ? <><Button color="error" variant="contained" disabled={busy} onClick={stop}>Yes, unlink {l.phone}</Button><Button onClick={() => setSure(false)}>Keep it</Button></> : <Button color="error" onClick={() => setSure(true)}>Unlink</Button>}</Box>)}
      {l.state === 'scan' && <>
        {l.code ? <><Typography fontWeight={600}>Type this code on your phone</Typography><Typography fontSize={34} fontWeight={800} sx={{ letterSpacing: 4, fontFamily: 'monospace' }}>{l.code.slice(0, 4)}-{l.code.slice(4)}</Typography><Typography>WhatsApp, Settings, Linked devices, Link a device, <b>Link with phone number instead</b>.</Typography></>
          : l.qr && <><Typography fontWeight={600}>Scan this with the phone that has this number</Typography><Typography>WhatsApp, Settings, Linked devices, <b>Link a device</b>.</Typography><Qr text={l.qr} /></>}
        <Box><Button disabled={busy} onClick={stop}>Stop</Button></Box></>}
      {l.state === 'starting' && <><Typography>Getting a code from WhatsApp…</Typography>{asked > 0 && Date.now() - asked > 25000 && <Alert severity="warning">This is taking long. The WhatsApp connector may not be running.</Alert>}<Box><Button disabled={busy} onClick={stop}>Stop</Button></Box></>}
      {l.state === 'off' && <>{l.error && <Alert severity="warning">{l.error}</Alert>}<Start busy={busy} start={(b) => act(() => api(path, b))} /><Box><Button color="error" disabled={busy} onClick={stop}>Remove</Button></Box></>}
    </Stack></Paper>
  );
}
function Link() {
  const { shop, reload } = useApp(), [fast, setFast] = useState(true), q = useLoad('/links', fast ? 2000 : 10000), toast = useToast(), [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [name, setName] = useState(''), states = q.data?.list.map((l) => l.id + l.state + l.name).join();
  useEffect(() => { setFast(/starting|scan/.test(states ?? '')); if (states !== undefined) reload(); }, [states]); // eslint-disable-line
  const act = async (fn) => { setBusy(true); try { await fn(); q.reload(); setFast(true); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const add = (b) => act(async () => { await api('/links', { ...b, name }); setAdding(false); setName(''); });
  const { go } = useApp();
  return (
    <Show q={q}>{({ list, most }) => { const works = list.some((l) => l.state === 'on' || l.state === 'away'); return <Stack spacing={2}>
      {works && <Paper sx={{ p: { xs: 2, sm: 3 }, display: 'flex', alignItems: 'center', gap: 1 }}><Switch checked={shop.on} disabled={busy} slotProps={{ input: { 'aria-label': 'The agent answers customers' } }} onChange={(e) => { const on = e.target.checked; act(async () => { await api('/shop', { on }, 'PUT'); await reload(); toast(on ? 'The agent now answers your customers' : 'The agent is off. Chats still show here.'); }); }} /><Box><Typography fontWeight={600}>{shop.on ? `The agent answers customers${list.length > 1 ? ' on all your numbers' : ''}` : 'The agent is off'}</Typography><Typography variant="body2" color="text.secondary">{shop.on ? 'Write in a chat yourself, here or on your phone, and it keeps quiet there for a few hours.' : 'Try it out first, then switch it on.'}</Typography></Box></Paper>}
      {works && !shop.alert && <Alert severity="warning" action={<Button onClick={() => go('agent/handover')}>Choose</Button>}>Nobody is set to take over when a customer wants to speak to a person.</Alert>}
      {list.map((l, i) => <Number key={l.id} l={l} main={i === 0} many={list.length > 1} act={act} busy={busy} />)}
      {list.length > 1 && <Typography variant="body2" color="text.secondary">Customers are answered from the number they wrote to. The main number is for people who have not written to you yet, for example when you tell them their order is ready.</Typography>}
      {list.length === 0 || adding ? <Paper sx={{ p: { xs: 2, sm: 3 } }}><Stack spacing={2}>
        <Typography>{list.length ? 'Link another number your customers write to.' : 'Link the WhatsApp number your customers write to. It keeps working on your phone as before. You can add more numbers afterwards.'}</Typography>
        {list.length > 0 && <NameField value={name} onChange={(e) => setName(e.target.value)} />}
        <Start busy={busy} start={add} />{adding && <Box><Button onClick={() => setAdding(false)}>Cancel</Button></Box>}
        <Alert severity="info">This uses WhatsApp Web, not WhatsApp's official service for companies. The agent only answers people who write to you, at a normal pace, but WhatsApp can still block a number. Use business numbers, not your private one.</Alert>
      </Stack></Paper> : list.length < most ? <Box><Button variant="outlined" onClick={() => setAdding(true)}>Add another number</Button></Box> : <Typography variant="body2" color="text.secondary">You have linked the most numbers there can be ({most}).</Typography>}
    </Stack>; }}</Show>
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
function Handover() {
  const { shop, reload } = useApp(), toast = useToast(), [busy, setBusy] = useState(false);
  const test = async () => { setBusy(true); try { await api('/handover/test', {}); toast(`A test message is on its way to ${shop.alertName || shop.alert}`); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  return <Paper sx={{ p: { xs: 2, sm: 3 } }}><Stack spacing={2}>
    <Box><Typography fontWeight={600}>Who takes over when a customer wants a person?</Typography><Typography variant="body2" color="text.secondary">Also for complaints, refunds and anything the agent does not know. The agent stays on in that chat until you switch it off there.</Typography></Box>
    {!shop.alert && <Alert severity="warning">Nobody yet. Customers who ask for a person only show under "Needs you" on Home.</Alert>}
    <Form initial={{ alert: shop.alert ?? '', alertName: shop.alertName ?? '', alertShare: !!shop.alertShare }} save={(f) => api('/shop', f, 'PUT')} onDone={reload} extra={shop.alert ? <Button disabled={busy} onClick={test}>Send a test message</Button> : undefined}>{(f, set) => <Takeover f={f} set={set} />}</Form>
  </Stack></Paper>;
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
  const { go } = useApp(), tab = ['whatsapp', 'handover', 'try', 'knows'].includes(arg) ? arg : 'whatsapp';
  return <><PageHeader title="Agent" /><Tabs variant="scrollable" allowScrollButtonsMobile value={tab} onChange={(_, v) => go(`agent/${v}`)} sx={{ mb: 2 }}><Tab value="whatsapp" label="WhatsApp" /><Tab value="handover" label="Handover" /><Tab value="try" label="Try it" /><Tab value="knows" label="What it knows" /></Tabs><Box sx={{ maxWidth: 820 }}>{tab === 'whatsapp' ? <Link /> : tab === 'handover' ? <Handover /> : tab === 'try' ? <TryIt /> : <Knows />}</Box></>;
}
