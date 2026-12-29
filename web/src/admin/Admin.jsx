// Lydweb's own dashboard. The server gives nothing of this to anybody but the admin.
import { useState } from 'react';
import { Box, Paper, TextField, Button, Divider, ListItemButton, Tabs, Tab, Alert, Stack, IconButton, FormControlLabel, Checkbox } from '@mui/material';
import HomeIcon from '@mui/icons-material/SpaceDashboardOutlined';
import ShopIcon from '@mui/icons-material/StorefrontOutlined';
import InvoiceIcon from '@mui/icons-material/ReceiptLongOutlined';
import MoneyIcon from '@mui/icons-material/PaymentsOutlined';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import { Typography } from '../components/text.jsx';
import { PageHeader, SearchAdd, Show, Stat, Tone, Empty, Form, SimpleDialog, Line, Reason, Choose, DateField, Row, AddButton, useToast } from '../components/kit.jsx';
import { Frame } from '../components/frame.jsx';
import { Money, cash, owing, said } from '../components/money.jsx';
import { api, server, place, useServer, useLoad, usd, day, newKey } from '../api.js';
import { inApp, printPage } from '../phone.js';
import { Ctx, useApp } from '../ctx.js';
import Setup from '../pages/Setup.jsx';
import { Fees } from './Fees.jsx';

const STATUS = { active: ['ok', 'Active'], paused: ['bad', 'Paused'], none: ['warn', 'No subscription yet'] };
const State = ({ s }) => <Tone tone={STATUS[s.status][0]}>{STATUS[s.status][1]}</Tone>;
const TOLD = { waiting: ['info', 'Being sent'], sent: ['ok', 'Sent on WhatsApp'], failed: ['bad', 'Not sent'], soon: ['info', 'Waiting to be sent'], no: ['muted', 'Not sent yet'] };
const Told = ({ i }) => <Tone tone={TOLD[i.told][0]}>{TOLD[i.told][1]}{i.why && i.told !== 'sent' ? `: ${i.why}` : ''}</Tone>;
const Side = ({ i }) => (i.state === 'paid' ? <Tone tone="ok">Paid</Tone> : i.state === 'cancelled' ? <Tone>Cancelled</Tone> : <><Typography fontWeight={600}>{usd(i.total - i.paid)}</Typography><Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}><Tone tone={i.state === 'late' ? 'bad' : 'muted'}>{i.state === 'late' ? 'Was due' : 'Due'} {day(i.due)}</Tone></Typography></>);
const Rows = ({ rows, empty, onOpen, left, right }) => <Paper>{rows.length === 0 ? <Empty>{empty}</Empty> : rows.map((r, n) => <Box key={r.id}>{n > 0 && <Divider />}<ListItemButton onClick={() => onOpen(r)} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.25 }}><Box sx={{ minWidth: 0 }}>{left(r)}</Box><Box sx={{ textAlign: 'right', flex: 'none' }}>{right(r)}</Box></ListItemButton></Box>)}</Paper>;
const Two = ({ a, b }) => <><Typography fontWeight={600}>{a}</Typography><Typography variant="body2" color="text.secondary" component="div">{b}</Typography></>;
const InvoiceRows = ({ rows, onOpen, named }) => <Rows rows={rows} empty="No invoices." onOpen={onOpen} left={(i) => <Two a={named ? i.name : i.no} b={<>{named && `${i.no} · `}{day(i.day)} · <Told i={i} /></>} />} right={(i) => <Side i={i} />} />;
const PayRows = ({ rows, onOpen, named }) => <Rows rows={rows} empty="No payments." onOpen={onOpen} left={(p) => <Two a={named ? p.name : p.what} b={`${named ? `${p.what} · ` : ''}${day(p.day)} · ${p.how}${p.ref ? `, ref ${p.ref}` : ''}`} />} right={(p) => (p.cancelled ? <Tone tone="bad">Cancelled</Tone> : <Typography fontWeight={600}>{p.words}</Typography>)} />;

/** Records money that came in. shop: a business already chosen. invoice: the one that is paid. */
function Pay({ shop, invoice, onClose, onDone }) {
  const { today, rates, reload } = useApp(), toast = useToast(), all = useLoad(shop ? null : '/admin/overview'), [id, setId] = useState(shop ?? ''), q = useLoad(id ? `/admin/shops/${id}` : null), [key] = useState(newKey), list = (all.data?.shops ?? []).filter((s) => s.status !== 'none');
  return <SimpleDialog open onClose={onClose} title="Record a payment"><Stack spacing={2}>
    {!shop && <Show q={all}>{() => (list.length ? <Choose label="Business" value={id} onChange={(e) => setId(e.target.value)} options={list.map((s) => [s.id, s.name])} /> : <Alert severity="info">No business has a subscription yet. Open one under Businesses and set it up.</Alert>)}</Show>}
    {id && <Show q={q}>{(s) => { const a = s.account, open = s.invoices.filter((i) => i.state === 'open' || i.state === 'late'), pick = invoice ?? open.at(-1)?.id ?? (a.setupDone ? 'months' : 'setup');
      const cost = (w, n) => { const i = open.find((x) => x.id === w); return (i ? i.total - i.paid : w === 'setup' ? a.setup : w === 'months' ? a.monthly * (Number(n) || 0) : 0) / 100 || ''; };
      return <Form key={id} label="Record payment" done="" initial={{ for: pick, months: '1', note: '', day: today, ...cash(cost(pick, 1)) }} save={(f) => api('/admin/pay', { ...f, shop: id, key })} onDone={(r) => { toast(...said(r, 'Payment recorded')); reload(); onDone(); }}>{(f, set, setF) => <>
        <Choose label="For" value={f.for} onChange={(e) => setF((x) => owing({ ...x, for: e.target.value }, cost(e.target.value, x.months)))} options={[...open.map((i) => [i.id, `Invoice ${i.no}: ${usd(i.total - i.paid)}`]), ...(!a.setupDone ? [['setup', `Setup fee: ${usd(a.setup)}`]] : []), ['months', 'Subscription, paid ahead'], ['other', 'Something else']]} />
        {f.for === 'months' && <TextField label="How many months" value={f.months} onChange={(e) => setF((x) => owing({ ...x, months: e.target.value }, cost('months', e.target.value)))} helperText={open.length ? 'There are open invoices. Money for those belongs to them.' : 'These months will not be invoiced again.'} />}
        {f.for === 'other' && <TextField label="What for" value={f.note} onChange={set('note')} />}
        <Money f={f} setF={setF} rates={rates} paper={open.some((i) => i.id === f.for) ? 'Send the invoice, with this payment on it, as a PDF on WhatsApp' : 'Send the receipt as a PDF on WhatsApp'} /><DateField label="Paid on" value={f.day} onChange={set('day')} /></>}</Form>; }}</Show>}
  </Stack></SimpleDialog>;
}
function Payment({ p, onClose, onDone }) {
  const [cancel, setCancel] = useState(false), [busy, setBusy] = useState(false), toast = useToast(), send = async () => { setBusy(true); try { await api(`/admin/payments/${p.id}/send`, {}); toast('The PDF is being sent'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  if (cancel) return <Reason title="Cancel this payment" text="It stays in the records as cancelled, and what it paid for is open again." label="Cancel the payment" path={`/admin/payments/${p.id}/cancel`} onClose={() => setCancel(false)} onDone={onDone} />;
  return <SimpleDialog open onClose={onClose} title={`Payment ${p.receipt}`}><Paper className="printable" sx={{ p: 2.5 }}><Typography fontWeight={700} textAlign="center" sx={{ mb: 1.5 }}>Lydweb</Typography><Line label="Receipt">{p.receipt}</Line><Line label="Business">{p.name}</Line><Line label="For">{p.what}</Line><Line label="Paid on">{day(p.day)}</Line><Line label="Payment method">{p.how}{p.ref && `, ref ${p.ref}`}</Line><Line label="Paid" strong>{p.words}</Line>{p.rate > 1 && <Line label="Rate for $1">{p.rate}</Line>}<Line label="Recorded by">{p.by}</Line>{p.cancelled && <Line label="Cancelled"><Tone tone="bad">{day(p.cancelled)}: {p.why}</Tone></Line>}<Typography variant="body2" color="text.secondary" textAlign="center" sx={{ mt: 1.5 }}>Not a fiscal tax invoice</Typography></Paper>
    <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>{!p.cancelled && <Button variant="contained" disabled={busy} onClick={send}>Send on WhatsApp</Button>}<Button onClick={() => printPage(`Receipt ${p.receipt}`)}>Print</Button>{!p.cancelled && <Button color="error" onClick={() => setCancel(true)}>Cancel payment</Button>}</Box></SimpleDialog>;
}
function Invoice({ id, onClose, onChanged }) {
  const q = useLoad(`/admin/invoices/${id}`), toast = useToast(), [mode, setMode] = useState(''), [busy, setBusy] = useState(false), done = () => { setMode(''); q.reload(); onChanged(); };
  const send = async () => { setBusy(true); try { await api(`/admin/invoices/${id}/send`, {}); toast('The invoice is being sent'); done(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  if (mode === 'pay') return <Pay shop={q.data.shop} invoice={id} onClose={() => setMode('')} onDone={done} />;
  if (mode === 'cancel') return <Reason title={`Cancel ${q.data.no}`} text="It stays in the records as cancelled, and is not made again." label="Cancel the invoice" path={`/admin/invoices/${id}/cancel`} onClose={() => setMode('')} onDone={done} />;
  return <SimpleDialog open onClose={onClose} title={q.data ? `Invoice ${q.data.no}` : '…'}><Show q={q}>{(i) => { const open = i.state === 'open' || i.state === 'late'; return <>
    <Paper className="printable" sx={{ p: 2.5 }}><Typography fontWeight={700} textAlign="center">Lydweb</Typography><Typography variant="body2" color="text.secondary" textAlign="center" sx={{ mb: 1.5 }}>Lydweb Agent</Typography>
      {i.cancelled && <Typography color="error" textAlign="center">CANCELLED {day(i.cancelled)}: {i.cancelledWhy}</Typography>}<Line label="Invoice">{i.no}</Line><Line label="To">{i.name}<br />{i.contact}, {i.phone}</Line><Line label="Date">{day(i.day)}</Line><Line label="Pay by">{day(i.due)}</Line><Divider sx={{ my: 1 }} />{i.lines.map((l, n) => <Line key={n} label={l.what}>{usd(l.amount)}</Line>)}<Divider sx={{ my: 1 }} />
      <Line label="Total" strong>{usd(i.total)}</Line>{i.paid > 0 && <><Line label="Paid">{usd(i.paid)}</Line><Line label="Left to pay" strong>{usd(i.total - i.paid)}</Line></>}{i.pay && open && <Typography variant="body2" sx={{ mt: 1 }}>How to pay: {i.pay}</Typography>}<Typography variant="body2" color="text.secondary" textAlign="center" sx={{ mt: 1.5 }}>Not a fiscal tax invoice</Typography></Paper>
    <Box sx={{ mt: 1.5 }}><Told i={i} />{i.sentAt && <Typography component="span" color="text.secondary"> · {new Date(i.sentAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Typography>}</Box>
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5 }}>{open && <><Button variant="contained" onClick={() => setMode('pay')}>Record payment</Button><Button variant="outlined" disabled={busy} onClick={send}>{i.sentAt ? 'Send again' : 'Send on WhatsApp now'}</Button></>}<Button onClick={() => printPage(`Invoice ${i.no}`)}>Print or PDF</Button>{open && i.paid === 0 && <Button color="error" onClick={() => setMode('cancel')}>Cancel invoice</Button>}</Box>
    {open && <Box sx={{ mt: 2 }}><Typography fontWeight={600}>The message</Typography><Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{i.text}</Typography></Box>}
    {i.payments.length > 0 && <Box sx={{ mt: 2 }}><Typography fontWeight={600}>Payments</Typography>{i.payments.map((p) => <Line key={p.id} label={`${day(p.day)} · ${p.how}`}>{p.cancelled ? <Tone tone="bad">Cancelled</Tone> : p.words}</Line>)}</Box>}</>; }}</Show></SimpleDialog>;
}
function NewInvoice({ shop, onClose, onDone }) {
  const [key] = useState(newKey), toast = useToast();
  return <SimpleDialog open onClose={onClose} title="New invoice"><Form label="Make the invoice" done="" initial={{ lines: [{ what: '', amount: '' }], send: true }} save={(f) => api(`/admin/shops/${shop}/invoices`, { ...f, key })} onDone={(r) => { toast(r.why ? `Made, but not sent: ${r.why}.` : 'The invoice is made', r.why ? 'warning' : 'success'); onDone(); }}>{(f, set) => { const put = (n, k) => (e) => set('lines')(f.lines.map((l, x) => (x === n ? { ...l, [k]: e.target.value } : l))); return <>
    <Typography variant="body2" color="text.secondary">For something extra. The monthly invoices are made by themselves.</Typography>
    {f.lines.map((l, n) => <Box key={n} sx={{ display: 'grid', gridTemplateColumns: '1fr 110px 40px', gap: 1 }}><TextField label="What for" value={l.what} onChange={put(n, 'what')} /><TextField label="Amount in $" value={l.amount} onChange={put(n, 'amount')} slotProps={{ htmlInput: { inputMode: 'decimal' } }} /><IconButton aria-label="Remove line" disabled={f.lines.length === 1} onClick={() => set('lines')(f.lines.filter((_, x) => x !== n))}><DeleteIcon fontSize="small" /></IconButton></Box>)}
    <Box><Button onClick={() => set('lines')([...f.lines, { what: '', amount: '' }])}>Add another line</Button></Box><FormControlLabel control={<Checkbox checked={f.send} onChange={(e) => set('send')(e.target.checked)} />} label="Send it on WhatsApp now" /></>; }}</Form></SimpleDialog>;
}

function Home() {
  const { go } = useApp(), q = useLoad('/admin/overview');
  return <><PageHeader title="Lydweb" sub="What your businesses pay for Lydweb Agent" /><Show q={q}>{(d) => { const late = d.shops.filter((s) => s.owed > 0), fresh = d.shops.filter((s) => s.status === 'none'); return <>
    {d.sender.why && <Alert severity="warning" sx={{ mb: 2 }} action={<Button onClick={() => go('settings')}>Settings</Button>}>Invoices are not going out: {d.sender.why}.</Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 3 }}><Stat label="Paying each month" value={usd(d.monthly)} note={`${d.active} active ${d.active === 1 ? 'business' : 'businesses'}`} /><Stat label="Taken this month" value={usd(d.taken)} /><Stat label="Open invoices" value={usd(d.owed)} /><Stat label="Late" value={usd(d.late)} tone={d.late ? 'bad' : 'ok'} /></Box>
    <Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Who owes you</Typography><Box sx={{ mb: 3 }}><Rows rows={late} empty="Nobody. Good." onOpen={(s) => go(`shops/${s.id}`)} left={(s) => <Two a={s.name} b={<State s={s} />} />} right={(s) => <><Typography fontWeight={600}>{usd(s.owed)}</Typography>{s.late > 0 && <Typography variant="body2"><Tone tone="bad">{usd(s.late)} late</Tone></Typography>}</>} /></Box>
    {fresh.length > 0 && <><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>No subscription yet</Typography><Rows rows={fresh} onOpen={(s) => go(`shops/${s.id}`)} left={(s) => <Two a={s.name} b={`Joined ${day(new Date(s.created).toLocaleDateString('en-CA'))}`} />} right={() => <Tone tone="info">Set it up</Tone>} /></>}</>; }}</Show></>;
}
/** A password that is easy to say on the phone: kepa-7263-tumi. */
const easy = () => { const r = crypto.getRandomValues(new Uint32Array(12)), c = 'bdfghkmnprstvz', v = 'aeiou', pair = (i) => c[r[i] % c.length] + v[r[i + 1] % 5]; return `${pair(0)}${pair(2)}-${[4, 5, 6, 7].map((i) => r[i] % 10).join('')}-${pair(8)}${pair(10)}`; };
function Password({ shop, person, onClose }) {
  const [given, setGiven] = useState(null), toast = useToast(), words = given && `Lydweb Agent\nSign in with: ${person.login}\nPassword: ${given}`;
  if (given) return <SimpleDialog open onClose={onClose} title={`New password for ${person.name}`}><Stack spacing={2}><Paper sx={{ p: 2 }}><Line label="Sign in with">{person.login}</Line><Line label="Password" strong>{given}</Line></Paper><Typography variant="body2" color="text.secondary">Give it to them now: it is not shown again. The old password has stopped working.</Typography><Box><Button variant="contained" onClick={() => navigator.clipboard.writeText(words).then(() => toast('Copied'), () => toast('Could not copy it. Write it down.', 'error'))}>Copy</Button></Box></Stack></SimpleDialog>;
  return <SimpleDialog open onClose={onClose} title={`New password for ${person.name}`}><Form initial={{ password: easy() }} label="Set the password" done="" save={async (f) => { await api(`/admin/shops/${shop}/people/${person.id}/password`, f); return f.password; }} onDone={setGiven}>{(f, set) => <><Typography>They are signed out everywhere and sign in again with this one. Make sure it is really them who asks.</Typography><TextField label="New password" value={f.password} onChange={set('password')} helperText="At least 8 characters" slotProps={{ htmlInput: { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } }} /></>}</Form></SimpleDialog>;
}
function Shop({ id }) {
  const { today, go, enter } = useApp(), [who, setWho] = useState(null), [busy, setBusy] = useState(false), q = useLoad(`/admin/shops/${id}`), [mode, setMode] = useState(''), [inv, setInv] = useState(null), [paid, setPaid] = useState(null), done = () => { setMode(''); setPaid(null); q.reload(); }, toast = useToast();
  const status = async (a, to) => { try { await api(`/admin/shops/${id}`, { contact: a.contact, phone: a.phone, setup: a.setup / 100, monthly: a.monthly / 100, status: to }, 'PUT'); toast(to === 'paused' ? 'Paused. Their agent has stopped.' : 'Active again'); } catch (e) { toast(e.message, 'error'); } done(); };
  return <Show q={q}>{(s) => { const a = s.account, owner = s.people.find((p) => p.role === 'owner'); return <>
    <Button onClick={() => go('shops')} sx={{ mb: 1, ml: -1 }}>All businesses</Button><PageHeader title={s.name} sub={<State s={{ status: a?.status ?? 'none' }} />} right={<Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}><Button variant="outlined" disabled={busy} onClick={async () => { setBusy(true); try { await enter(id); } catch (e) { toast(e.message, 'error'); setBusy(false); } }}>Open their account</Button>{a && <Button variant="contained" onClick={() => setMode('pay')}>Record payment</Button>}</Box>} />
    <Box sx={{ maxWidth: 820 }}><Paper sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}>{a ? <><Line label="Monthly fee" strong>{usd(a.monthly)}</Line><Line label="Setup fee">{usd(a.setup)}{a.setupDone ? '' : ' (not invoiced)'}</Line><Line label="Next monthly invoice">{a.status === 'paused' ? 'None while paused' : day(a.next)}</Line><Line label="Invoices go to">{a.contact}<br />{a.phone}</Line></> : <Typography sx={{ mb: 1 }}>This business has no subscription, so it is not invoiced.</Typography>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5 }}><Button variant={a ? 'outlined' : 'contained'} onClick={() => setMode('fees')}>{a ? 'Change' : 'Set up the subscription'}</Button>{a && <Button onClick={() => setMode('invoice')}>New invoice</Button>}{a && (a.status === 'paused' ? <Button onClick={() => status(a, 'active')}>Start again</Button> : mode === 'pause' ? <Button color="error" variant="contained" onClick={() => status(a, 'paused')}>Yes, pause it</Button> : <Button color="error" onClick={() => setMode('pause')}>Pause</Button>)}</Box>
      {mode === 'pause' && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Their agent stops answering, no reminders go out and no new invoices are made. They can still sign in and see their records.</Typography>}</Paper>
      <Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Who can sign in</Typography><Paper sx={{ mb: 3 }}>{s.people.map((p, n) => <Box key={p.id}>{n > 0 && <Divider />}<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, px: 2, py: 1.25 }}><Box sx={{ minWidth: 0 }}><Two a={p.name} b={`${p.login} · ${p.active ? (p.role === 'owner' ? 'Owner' : 'Staff') : 'Closed'}`} /></Box><Button sx={{ flex: 'none' }} onClick={() => setWho(p)}>New password</Button></Box></Box>)}</Paper>
      {a && <><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Invoices</Typography><Box sx={{ mb: 3 }}><InvoiceRows rows={s.invoices} onOpen={(i) => setInv(i.id)} /></Box><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Payments</Typography><PayRows rows={s.payments} onOpen={setPaid} /></>}</Box>
    {who && <Password shop={id} person={who} onClose={() => setWho(null)} />}
    {mode === 'fees' && <SimpleDialog open onClose={() => setMode('')} title="Subscription"><Form initial={{ contact: a?.contact ?? owner?.name ?? '', phone: a?.phone ?? (owner?.login.includes('@') ? '' : owner?.login ?? ''), setup: String((a?.setup ?? s.fees.setup) / 100), monthly: String((a?.monthly ?? s.fees.monthly) / 100), next: a?.next ?? today, status: a?.status ?? 'active', ...(!a && { first: true, send: true }) }} save={(f) => api(`/admin/shops/${id}`, f, 'PUT')} onDone={done}>{(f, set) => <Fees f={f} set={set} first={!a} />}</Form></SimpleDialog>}
    {mode === 'pay' && <Pay shop={id} onClose={() => setMode('')} onDone={done} />}{mode === 'invoice' && <NewInvoice shop={id} onClose={() => setMode('')} onDone={done} />}{inv && <Invoice id={inv} onClose={() => setInv(null)} onChanged={q.reload} />}{paid && <Payment p={paid} onClose={() => setPaid(null)} onDone={done} />}</>; }}</Show>;
}
function New() {
  const { go, today } = useApp(), q = useLoad('/admin/settings'), toast = useToast();
  return <Show q={q}>{(s) => <Setup fees={{ setup: String(s.setup / 100), monthly: String(s.monthly / 100), next: today, contactPhone: '', send: s.auto }} onBack={() => go('shops')} onDone={(r) => { toast('The business is ready'); go(`shops/${r.id}`); }} />}</Show>;
}
function Shops({ arg }) {
  const { go } = useApp(), q = useLoad(arg ? null : '/admin/overview'), [find, setFind] = useState('');
  if (arg === 'new') return <New />;
  if (arg) return <Shop key={arg} id={arg} />;
  return <><PageHeader title="Businesses" /><SearchAdd value={find} onChange={setFind} placeholder="Name of the business" onAdd={() => go('shops/new')} addLabel="New business" /><Show q={q}>{(d) => <Rows rows={d.shops.filter((s) => s.name.toLowerCase().includes(find.trim().toLowerCase()))} empty={find ? 'Nothing found.' : 'No businesses yet.'} onOpen={(s) => go(`shops/${s.id}`)} left={(s) => <Two a={s.name} b={<><State s={s} /> · WhatsApp {s.link === 'on' ? 'linked' : s.link === 'away' ? 'not connected' : 'not linked'}{s.own && ' · sends your invoices'}</>} />} right={(s) => <>{s.monthly > 0 && <Typography>{usd(s.monthly)} a month</Typography>}{s.owed > 0 && <Typography variant="body2"><Tone tone={s.late ? 'bad' : 'warn'}>Owes {usd(s.owed)}</Tone></Typography>}</>} />}</Show></>;
}
function Invoices() {
  const [all, setAll] = useState(false), q = useLoad(`/admin/invoices${all ? '?all=1' : ''}`), [open, setOpen] = useState(null);
  return <><PageHeader title="Invoices" /><Tabs value={all ? 'all' : 'open'} onChange={(_, v) => setAll(v === 'all')} sx={{ mb: 2 }}><Tab value="open" label="Open" /><Tab value="all" label="All" /></Tabs><Show q={q}>{(rows) => <InvoiceRows named rows={rows} onOpen={(i) => setOpen(i.id)} />}</Show>{open && <Invoice id={open} onClose={() => setOpen(null)} onChanged={q.reload} />}</>;
}
function Payments() {
  const { today } = useApp(), [month, setMonth] = useState(today.slice(0, 7)), q = useLoad(`/admin/payments?month=${month}`), [open, setOpen] = useState(null), [add, setAdd] = useState(false);
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 15)); return [d.toISOString().slice(0, 7), d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })]; });
  return <><PageHeader title="Payments" right={<AddButton label="Record a payment" onClick={() => setAdd(true)} />} /><Choose label="Month" value={month} onChange={(e) => setMonth(e.target.value)} options={months} sx={{ maxWidth: 260, mb: 2 }} /><Show q={q}>{({ rows }) => <><Typography sx={{ mb: 1.5 }}>Taken: <b>{usd(rows.reduce((a, p) => a + p.amount, 0))}</b></Typography><PayRows named rows={rows} onOpen={setOpen} /></>}</Show>{open && <Payment p={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); q.reload(); }} />}{add && <Pay onClose={() => setAdd(false)} onDone={() => { setAdd(false); q.reload(); }} />}</>;
}
/** Which server this one device talks to. */
function Device() {
  const [to, setTo] = useState(null);
  return <Paper sx={{ p: { xs: 2, sm: 3 }, maxWidth: 820, mb: 2 }}><Typography fontWeight={600}>This device</Typography><Typography sx={{ my: 0.5 }}>{server === 'live' ? <Tone tone="ok">Uses the live server</Tone> : <Tone tone="warn">Uses the test server {place === 'cloud' ? 'in the cloud' : 'on your computer'}</Tone>}</Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{server === 'live' ? 'For trying things. Plugged into your computer, this device uses the test server there; otherwise the one in the cloud. The two have separate accounts and businesses. Other devices stay as they are.' : 'Your real businesses are on the live server.'}</Typography>
    {to ? <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}><Button variant="contained" onClick={() => useServer(to)}>Yes, use the {to} server</Button><Button onClick={() => setTo(null)}>Cancel</Button></Box> : <Button variant="outlined" onClick={() => setTo(server === 'live' ? 'test' : 'live')}>Switch to {server === 'live' ? 'test' : 'live'}</Button>}</Paper>;
}
const Mine = () => { const [n, again] = useState(0); return <Paper sx={{ p: { xs: 2, sm: 3 }, maxWidth: 820, mt: 2 }}><Form key={n} initial={{ old: '', password: '' }} label="Change my password" done="Your password is changed" save={(f) => api('/admin/password', f)} onDone={() => again(n + 1)}>{(f, set) => <><Typography fontWeight={600}>Your own password</Typography><Row><TextField label="Password now" type="password" value={f.old} onChange={set('old')} autoComplete="current-password" /><TextField label="New password" type="password" value={f.password} onChange={set('password')} autoComplete="new-password" helperText="At least 12 characters: it opens every business" /></Row></>}</Form></Paper>; };
function Settings() {
  const q = useLoad('/admin/settings');
  return <><PageHeader title="Settings" />{inApp && <Device />}<Show q={q}>{(s) => { const known = s.senders.some((x) => x.phone === s.sender); return <Paper sx={{ p: { xs: 2, sm: 3 }, maxWidth: 820 }}><Form initial={{ setup: String(s.setup / 100), monthly: String(s.monthly / 100), dueDays: String(s.dueDays), auto: s.auto, pay: s.pay, words: s.words, sender: s.sender ?? '' }} save={(f) => api('/admin/settings', f, 'PUT')} onDone={q.reload}>{(f, set) => <>
    <Typography fontWeight={600}>Sending invoices</Typography>
    <Choose label="Send from this WhatsApp number" value={f.sender} onChange={set('sender')} options={[['', 'None'], ...(s.sender && !known ? [[s.sender, `${s.sender} (not linked)`]] : []), ...s.senders.map((x) => [x.phone, `${x.phone}, linked at ${x.shop}`])]} helperText="Choose a number of your own, never a customer's." />
    <Box><FormControlLabel control={<Checkbox checked={f.auto} onChange={set('auto')} />} label="Send the monthly invoices by themselves" /><Typography variant="body2" color="text.secondary">They go out between 8:00 and 18:00. After an invoice, the agent keeps out of that chat for 30 days, so you answer questions about money yourself.</Typography></Box>
    <TextField label="How can they pay you?" value={f.pay} onChange={set('pay')} placeholder="EcoCash 077… (name), or cash" multiline />
    <TextField label="The message" value={f.words} onChange={set('words')} multiline minRows={6} helperText="{name}, {shop}, {no}, {lines}, {total}, {due} and {pay} are filled in" />
    <Typography fontWeight={600}>For new businesses</Typography><Row><TextField label="Setup fee in $" value={f.setup} onChange={set('setup')} /><TextField label="Monthly fee in $" value={f.monthly} onChange={set('monthly')} /><TextField label="Days to pay" value={f.dueDays} onChange={set('dueDays')} /></Row></>}</Form></Paper>; }}</Show><Mine /></>;
}

const PAGES = { home: ['Overview', HomeIcon, Home], shops: ['Businesses', ShopIcon, Shops], invoices: ['Invoices', InvoiceIcon, Invoices], payments: ['Payments', MoneyIcon, Payments], settings: ['Settings', SettingsIcon, Settings] };
export default function Admin({ me, hash, onOut, enter }) {
  const [rates, setRates] = useState(me.rates), reload = () => api('/me').then((m) => setRates(m.rates)).catch(() => {}), [first, arg] = hash.split('/'), at = PAGES[first] ? first : 'home', Page = PAGES[at][2], go = (k) => { location.hash = k; };
  return <Ctx.Provider value={{ me: me.user, today: me.today, rates, reload, go, enter }}><Frame sub="Admin" user={me.user.name} role="Lydweb" pages={PAGES} at={at} go={go} onOut={onOut}><Page key={at} arg={arg} /></Frame></Ctx.Provider>;
}
