import { useDeferredValue, useState } from 'react';
import { Box, Paper, TextField, Button, Divider, ListItemButton, Tabs, Tab } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { PageHeader, SearchAdd, Show, Tone, Empty, Form, SimpleDialog, Line, Row, Reason, Choose, DateField, useToast } from '../components/kit.jsx';
import { api, useLoad, usd, inCash, day, when, newKey } from '../api.js';
import { printPage } from '../phone.js';
import { Money, cash, owing, said } from '../components/money.jsx';
import { useApp } from '../ctx.js';

export const Plan = ({ c }) => (c.state === 'ok' ? <Tone tone="ok">Paid until {day(c.paidUntil)}</Tone> : c.state === 'soon' ? <Tone tone="warn">Ends {day(c.paidUntil)}</Tone> : c.state === 'over' ? <Tone tone="bad">Ended {day(c.paidUntil)}</Tone> : c.state === 'left' ? <Tone>Left {day(c.left)}</Tone> : <Tone>No plan</Tone>);
function Edit({ c, onClose, onDone }) {
  const { type, shop, today } = useApp(), mine = shop.items.find((i) => i.id === c?.planId) ?? shop.items.find((i) => i.name === c?.plan);
  return <SimpleDialog open onClose={onClose} title={c ? `Change ${c.name}` : `New ${type.customer[0].toLowerCase()}`}>
    <Form initial={{ name: c?.name ?? '', phone: c?.phone ?? '', note: c?.note ?? '', ...(type.members && { planId: c ? mine?.id ?? '' : shop.items[0]?.id ?? '', joined: c ? c.joined ?? '' : today, ...(!c?.left && { paidUntil: c?.paidUntil ?? '' }), debt: c?.debt ? String(c.debt / 100) : '' }) }} save={(f) => (c ? api(`/customers/${c.id}`, f, 'PUT') : api('/customers', f))} onDone={onDone}>
      {(f, set) => <><TextField label="Name" value={f.name} onChange={set('name')} autoFocus /><TextField label="WhatsApp number" value={f.phone} onChange={set('phone')} placeholder="077…" />{type.members && <><Choose label="Plan" options={[['', 'No plan'], ...shop.items.map((i) => [i.id, i.name + (i.price !== '' ? ` · $${i.price}` : '')])]} value={f.planId} onChange={set('planId')} /><DateField label="Joined on" value={f.joined} onChange={set('joined')} />{f.paidUntil !== undefined && <DateField label="Paid until" value={f.paidUntil} onChange={set('paidUntil')} helperText={c ? 'Only to put right what is wrong. Record new payments with the payment button.' : 'If they already paid. Left empty, they owe from the day they joined.'} />}<TextField label="Old debt in $" value={f.debt} onChange={set('debt')} slotProps={{ htmlInput: { inputMode: 'decimal' } }} helperText="What they still owe from before. It comes on top of their plan, which adds up by itself after the paid-until day." /></>}<TextField label="Note, only for your team" value={f.note} onChange={set('note')} multiline /></>}
    </Form></SimpleDialog>;
}
const addMonths = (d, n) => { const [y, m, x] = d.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)); return `${last.toISOString().slice(0, 8)}${String(Math.min(x, last.getUTCDate())).padStart(2, '0')}`; };
const MONTHS = { month: 1, '3 months': 3, '6 months': 6, year: 12 };
function Pay({ c, onDone }) {
  const { shop, today } = useApp(), toast = useToast(), [key] = useState(newKey), plans = c.left ? [] : shop.items.filter((i) => i.price !== ''), debt = c.debt ?? 0, start = plans.find((i) => i.id === c.planId) ?? plans.find((i) => i.name === c.plan) ?? plans[0] ?? { id: 'debt', price: String(debt / 100) };
  const sum = (id, n) => (id === 'debt' ? String(debt / 100) : String(Math.round(Number(plans.find((i) => i.id === id).price) * 100 * (Number(n) || 0)) / 100));
  return <Form initial={{ item: start.id, times: '1', ...cash(start.price), day: today, carry: 'yes' }} label="Record payment" done="" save={(f) => api('/pay', { ...f, carry: f.carry === 'yes', customer: c.id, key })} onDone={(r) => { toast(...said(r, r.paidUntil ? `Paid until ${day(r.paidUntil)}` : 'Payment recorded')); onDone(r); }}>
    {(f, set, setF) => { const old = f.item === 'debt', item = plans.find((i) => i.id === f.item), months = MONTHS[item?.unit], late = !old && c.paidUntil && c.paidUntil < f.day && (months || item?.unit === 'week'), n = Number(f.times) || 1, until = months && day(addMonths(f.carry === 'yes' ? c.paidUntil : f.day, months * n)); return <>
      <Row><Choose label="For" options={[...plans.map((i) => [i.id, `${i.name} · $${i.price}`]), ...(debt ? [['debt', `Old debt · ${usd(debt)}`]] : [])]} value={f.item} onChange={(e) => setF((x) => owing({ ...x, item: e.target.value, times: e.target.value === 'debt' ? '1' : x.times }, sum(e.target.value, x.times)))} helperText={old ? 'You can enter a part of it as the amount.' : undefined} />{!old && <TextField label="How many times" value={f.times} onChange={(e) => setF((x) => owing({ ...x, times: e.target.value }, sum(x.item, e.target.value)))} sx={{ maxWidth: { sm: 150 } }} />}</Row>
      {late && <Choose label="They were overdue. The payment counts" value={f.carry} onChange={set('carry')} options={[['yes', `From ${day(c.paidUntil)}, when the last one ended`], ['no', 'From the day they pay, for somebody who stayed away']]} helperText={until && `They will be paid until ${until}.`} />}
      <Money f={f} setF={setF} rates={shop.rates} /><DateField label="Paid on" value={f.day} onChange={set('day')} /></>; }}
  </Form>;
}
function Receipt({ id, onClose, onChanged }) {
  const { owner, link } = useApp(), q = useLoad(`/payments/${id}`), toast = useToast(), [cancel, setCancel] = useState(false), [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { const r = await api(`/payments/${id}/send`, {}); toast(r.why ? `Not sent: ${r.why}.` : 'The receipt is being sent', r.why ? 'warning' : 'success'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  if (cancel) return <Reason title="Cancel this payment" text="It stays in the records as cancelled, and the member goes back to where they were before it." label="Cancel the payment" path={`/payments/${id}/cancel`} onClose={() => setCancel(false)} onDone={() => { onClose(); onChanged(); }} />;
  return <SimpleDialog open onClose={onClose} title="Receipt"><Show q={q}>{(p) => <>
    <Paper className="printable" sx={{ p: 2.5 }}><Typography fontWeight={700} textAlign="center">{p.shop.name}</Typography>{p.shop.address && <Typography variant="body2" color="text.secondary" textAlign="center">{p.shop.address}</Typography>}<Divider sx={{ my: 1.5 }} />
      {p.cancelled && <Typography color="error" textAlign="center">CANCELLED {day(p.cancelled)}: {p.why}</Typography>}{p.receipt && <Line label="Receipt">{p.receipt}</Line>}<Line label="Name">{p.name}</Line><Line label="For">{p.item ? `${p.times > 1 ? `${p.times} × ` : ''}${p.item}` : `No. ${p.no}`}</Line>{p.paidUntil && <Line label="Covers">{p.from ? `${day(p.from)} to ` : 'until '}{day(p.paidUntil)}</Line>}<Line label="Paid on">{day(p.day)}</Line><Line label="Paid with">{p.method}{p.ref && `, ref ${p.ref}`}</Line><Line label="Received by">{p.by}</Line><Line label="Paid" strong>{inCash(p)}</Line>{p.debt && !p.cancelled && <Line label="Old debt left after this">{usd(p.left)}</Line>}<Typography variant="body2" color="text.secondary" textAlign="center" sx={{ mt: 1.5 }}>Not a fiscal tax invoice</Typography></Paper>
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>{!p.cancelled && <Button variant="contained" disabled={busy || link !== 'on'} onClick={send}>{link === 'on' ? 'Send on WhatsApp' : 'Link WhatsApp to send'}</Button>}<Button onClick={() => printPage(`Receipt ${p.receipt ?? p.no ?? ''}`.trim())}>Print</Button>{owner && !p.cancelled && <Button color="error" onClick={() => setCancel(true)}>Cancel payment</Button>}</Box></>}</Show></SimpleDialog>;
}
function Card({ id, onClose, onChanged }) {
  const { type, shop, link, go, reload } = useApp(), q = useLoad(`/customers/${id}`), toast = useToast(), [mode, setMode] = useState(''), [paper, setPaper] = useState(null), [busy, setBusy] = useState(false);
  const plans = shop.items.filter((i) => i.price !== ''), fresh = () => { q.reload(); onChanged(); };
  const act = async (path, body, words) => { setBusy(true); try { const r = await api(`/customers/${id}/${path}`, body); toast(r?.at ? `Your numbers have sent all they may today. This one goes ${when(r.at)}.` : words); fresh(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); setMode(''); } };
  if (paper) return <Receipt id={paper} onClose={() => setPaper(null)} onChanged={fresh} />;
  if (mode === 'edit' && q.data) return <Edit c={q.data} onClose={() => setMode('')} onDone={() => { onClose(); onChanged(); }} />;
  return <SimpleDialog open onClose={onClose} title={q.data?.name ?? '…'}><Show q={q}>{(c) => (mode === 'pay' ? <Pay c={c} onDone={(r) => { setMode(''); fresh(); reload(); if (r.id) setPaper(r.id); }} /> : <>
      <Line label="WhatsApp">{c.phone}</Line>{type.members && <><Line label="Membership"><Plan c={c} /></Line>{c.owed > 0 && <Line label="Owes" strong><Tone tone="bad">{usd(c.owed)}</Tone></Line>}{c.debt > 0 && c.owed > c.debt && <Line label="Of which old debt">{usd(c.debt)}</Line>}{c.plan && <Line label="Plan">{c.plan}</Line>}{c.joined && <Line label="Joined">{day(c.joined)}</Line>}{c.reminded && <Line label="Last reminded">{day(c.reminded)}</Line>}</>}{c.note && <Line label="Note">{c.note}</Line>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', my: 2 }}>{type.members && (!c.left || c.debt > 0) && <Button variant="contained" disabled={!plans.length && !c.debt} onClick={() => setMode('pay')}>Record payment</Button>}{type.members && !c.left && (c.state === 'over' || c.state === 'soon' || c.owed > 0) && <Button variant="outlined" disabled={busy || link !== 'on'} onClick={() => act('remind', {}, 'The reminder is being sent')}>{link === 'on' ? 'Send reminder' : 'Link WhatsApp to remind'}</Button>}<Button onClick={() => go(`chats/${c.id}`)}>Chat</Button><Button onClick={() => setMode('edit')}>Change</Button>
        {type.members && (c.left ? <Button disabled={busy} onClick={() => act('left', { left: false }, 'They are a member again')}>Take back</Button> : mode === 'left' ? <Button color="error" variant="contained" disabled={busy} onClick={() => act('left', { left: true }, 'Marked as left')}>Yes, they left</Button> : <Button color="error" onClick={() => setMode('left')}>They left</Button>)}</Box>
      {mode === 'left' && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Their membership stops adding up and they get no reminders. Old debt stays on their card. You can take them back later.</Typography>}
      {c.payments.length > 0 && <><Typography fontWeight={600}>Payments</Typography>{c.payments.slice(0, 24).map((p) => <ListItemButton key={p.id} onClick={() => setPaper(p.id)} sx={{ display: 'flex', justifyContent: 'space-between', px: 1, mx: -1, borderRadius: 1 }}><Typography color="text.secondary">{day(p.day)} · {p.item ?? `${type.jobs.label[0]} ${p.no}`}</Typography>{p.cancelled ? <Tone tone="bad">Cancelled</Tone> : <Typography>{inCash(p)}</Typography>}</ListItemButton>)}</>}
      {c.jobs.length > 0 && <><Typography fontWeight={600} sx={{ mt: 1.5 }}>{type.jobs.label[1]}</Typography>{c.jobs.slice(0, 12).map((j) => <Line key={j.id} label={`${j.no}. ${j.lines.map((l) => `${l.qty} ${l.name}`).join(', ') || j.what}`}>{type.jobs.stages.find((s) => s.key === j.stage)?.label ?? 'Cancelled'}</Line>)}</>}
    </>)}</Show></SimpleDialog>;
}
export default function Customers({ arg }) {
  const { type, go } = useApp(), [find, setFind] = useState(''), late = useDeferredValue(find), [filter, setFilter] = useState(''), [open, setOpen] = useState(arg || null), [add, setAdd] = useState(false);
  const q = useLoad(`/customers?q=${encodeURIComponent(late)}&filter=${filter}`), [one, many] = type.customer;
  return (
    <>
      <PageHeader title={many} />
      <SearchAdd value={find} onChange={(v) => { setFind(v); setFilter(''); }} placeholder="First name or phone number" onAdd={() => setAdd(true)} addLabel={`New ${one.toLowerCase()}`} />
      {type.members && <Tabs value={filter} onChange={(_, v) => { setFilter(v); setFind(''); }} sx={{ mb: 1.5 }}><Tab value="" label="Everybody" /><Tab value="over" label="Overdue" /><Tab value="soon" label="Ends this week" /><Tab value="left" label="Left" /></Tabs>}
      <Show q={q}>{(rows) => <Paper>{rows.length === 0 ? <Empty>{find ? 'Nobody found.' : filter ? 'Nobody. Good.' : `No ${many.toLowerCase()} yet.`}</Empty> : rows.map((c, i) => <Box key={c.id}>{i > 0 && <Divider />}<ListItemButton onClick={() => setOpen(c.id)} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.25 }}><Box><Typography fontWeight={600}>{c.name}</Typography><Typography variant="body2" color="text.secondary">{c.phone}</Typography></Box>{type.members && <Box sx={{ textAlign: 'right' }}><Plan c={c} />{c.owed > 0 && <Typography variant="body2" fontWeight={600}>Owes {usd(c.owed)}</Typography>}</Box>}</ListItemButton></Box>)}</Paper>}</Show>
      {open && <Card id={open} onClose={() => { setOpen(null); if (arg) go('customers'); }} onChanged={q.reload} />}
      {add && <Edit onClose={() => setAdd(false)} onDone={() => { setAdd(false); q.reload(); }} />}
    </>
  );
}
