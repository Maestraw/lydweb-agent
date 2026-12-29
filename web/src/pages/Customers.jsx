import { useDeferredValue, useState } from 'react';
import { Box, Paper, TextField, Button, Divider, ListItemButton, Tabs, Tab } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { PageHeader, SearchAdd, Show, Tone, Empty, Form, SimpleDialog, Line, Choose, DateField, useToast } from '../components/kit.jsx';
import { api, useLoad, usd, day, newKey, METHODS } from '../api.js';
import { useApp } from '../ctx.js';

export const Plan = ({ c }) => (c.state === 'ok' ? <Tone tone="ok">Paid until {day(c.paidUntil)}</Tone> : c.state === 'soon' ? <Tone tone="warn">Ends {day(c.paidUntil)}</Tone> : c.state === 'over' ? <Tone tone="bad">Ended {day(c.paidUntil)}</Tone> : <Tone>No plan</Tone>);
function Edit({ c, onClose, onDone }) {
  const { type } = useApp();
  return <SimpleDialog open onClose={onClose} title={c ? `Change ${c.name}` : `New ${type.customer[0].toLowerCase()}`}>
    <Form initial={{ name: c?.name ?? '', phone: c?.phone ?? '', note: c?.note ?? '', ...(type.members && { paidUntil: c?.paidUntil ?? '' }) }} save={(f) => (c ? api(`/customers/${c.id}`, f, 'PUT') : api('/customers', f))} onDone={onDone}>
      {(f, set) => <><TextField label="Name" value={f.name} onChange={set('name')} autoFocus /><TextField label="WhatsApp number" value={f.phone} onChange={set('phone')} placeholder="077…" />{type.members && <DateField label="Paid until" value={f.paidUntil} onChange={set('paidUntil')} helperText="Only to put in what was already paid. Record new payments with the payment button." />}<TextField label="Note, only for your team" value={f.note} onChange={set('note')} multiline /></>}
    </Form></SimpleDialog>;
}
function Card({ id, onClose, onChanged }) {
  const { type, shop, link, go } = useApp(), q = useLoad(`/customers/${id}`), toast = useToast(), [mode, setMode] = useState(''), [key, setKey] = useState(newKey), [busy, setBusy] = useState(false);
  const plans = shop.items.filter((i) => i.price !== '');
  const remind = async (c) => { setBusy(true); try { await api(`/customers/${c.id}/remind`, {}); toast('The reminder is being sent'); q.reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  if (mode === 'edit' && q.data) return <Edit c={q.data} onClose={() => setMode('')} onDone={() => { onClose(); onChanged(); }} />;
  return <SimpleDialog open onClose={onClose} title={q.data?.name ?? '…'}><Show q={q}>{(c) => (mode === 'pay' ? (
    <Form initial={{ item: plans[0]?.id ?? '', amount: plans[0]?.price ?? '', method: 'cash', ref: '' }} label="Record payment" done="" save={(f) => api('/pay', { ...f, customer: c.id, key })} onDone={(r) => { toast(r.paidUntil ? `Paid until ${day(r.paidUntil)}` : 'Payment recorded'); setKey(newKey()); setMode(''); q.reload(); onChanged(); }}>
      {(f, set, setF) => <><Choose label="For" options={plans.map((i) => [i.id, `${i.name} · $${i.price}`])} value={f.item} onChange={(e) => setF((x) => ({ ...x, item: e.target.value, amount: plans.find((i) => i.id === e.target.value).price }))} /><TextField label="Amount in $" value={f.amount} onChange={set('amount')} /><Choose label="How" options={METHODS} value={f.method} onChange={set('method')} /><TextField label="Reference" value={f.ref} onChange={set('ref')} /></>}
    </Form>) : <>
      <Line label="WhatsApp">{c.phone}</Line>{type.members && <><Line label="Membership"><Plan c={c} /></Line>{c.plan && <Line label="Plan">{c.plan}</Line>}{c.reminded && <Line label="Last reminded">{day(c.reminded)}</Line>}</>}{c.note && <Line label="Note">{c.note}</Line>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', my: 2 }}>{type.members && <Button variant="contained" disabled={!plans.length} onClick={() => setMode('pay')}>Record payment</Button>}{type.members && (c.state === 'over' || c.state === 'soon') && <Button variant="outlined" disabled={busy || link !== 'on'} onClick={() => remind(c)}>{link === 'on' ? 'Send reminder' : 'Link WhatsApp to remind'}</Button>}<Button onClick={() => go(`chats/${c.id}`)}>Chat</Button><Button onClick={() => setMode('edit')}>Change</Button></Box>
      {c.payments.length > 0 && <><Typography fontWeight={600}>Payments</Typography>{c.payments.slice(0, 12).map((p) => <Line key={p.id} label={`${day(p.day)} · ${p.item ?? `${type.jobs.label[0]} ${p.no}`}`}>{usd(p.amount)}</Line>)}</>}
      {c.jobs.length > 0 && <><Typography fontWeight={600} sx={{ mt: 1.5 }}>{type.jobs.label[1]}</Typography>{c.jobs.slice(0, 12).map((j) => <Line key={j.id} label={`${j.no}. ${j.lines.map((l) => `${l.qty} ${l.name}`).join(', ') || j.what}`}>{type.jobs.stages.find((s) => s.key === j.stage)?.label ?? 'Cancelled'}</Line>)}</>}
    </>)}</Show></SimpleDialog>;
}
export default function Customers() {
  const { type } = useApp(), [find, setFind] = useState(''), late = useDeferredValue(find), [filter, setFilter] = useState(''), [open, setOpen] = useState(null), [add, setAdd] = useState(false);
  const q = useLoad(`/customers?q=${encodeURIComponent(late)}&filter=${filter}`), [one, many] = type.customer;
  return (
    <>
      <PageHeader title={many} />
      <SearchAdd value={find} onChange={(v) => { setFind(v); setFilter(''); }} placeholder="First name or phone number" onAdd={() => setAdd(true)} addLabel={`New ${one.toLowerCase()}`} />
      {type.members && <Tabs value={filter} onChange={(_, v) => { setFilter(v); setFind(''); }} sx={{ mb: 1.5 }}><Tab value="" label="Everybody" /><Tab value="over" label="Ended" /><Tab value="soon" label="Ends this week" /></Tabs>}
      <Show q={q}>{(rows) => <Paper>{rows.length === 0 ? <Empty>{find ? 'Nobody found.' : filter ? 'Nobody. Good.' : `No ${many.toLowerCase()} yet.`}</Empty> : rows.map((c, i) => <Box key={c.id}>{i > 0 && <Divider />}<ListItemButton onClick={() => setOpen(c.id)} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.25 }}><Box><Typography fontWeight={600}>{c.name}</Typography><Typography variant="body2" color="text.secondary">{c.phone}</Typography></Box>{type.members && <Plan c={c} />}</ListItemButton></Box>)}</Paper>}</Show>
      {open && <Card id={open} onClose={() => setOpen(null)} onChanged={q.reload} />}
      {add && <Edit onClose={() => setAdd(false)} onDone={() => { setAdd(false); q.reload(); }} />}
    </>
  );
}
