import { useRef, useState } from 'react';
import { Box, Paper, TextField, Button, Divider, Tabs, Tab, FormControlLabel, Switch, Alert } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Empty, Form, Row, useToast } from '../components/kit.jsx';
import { api, useLoad, day } from '../api.js';
import { useApp } from '../ctx.js';
import { Plan } from './Customers.jsx';

function Ready() {
  const q = useLoad('/reminders'), { shop, link } = useApp(), toast = useToast(), [busy, setBusy] = useState(false), on = link === 'on';
  const send = async (only) => { setBusy(true); try { const r = await api('/reminders', only ? { only } : {}); toast(r.skipped.length ? `${r.sent} sent. ${r.skipped[0].name}: ${r.skipped[0].why}.` : `${r.sent} ${r.sent === 1 ? 'reminder is' : 'reminders are'} being sent`, r.skipped.length ? 'warning' : 'success'); q.reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  return <Show q={q}>{(rows) => <>
    <Typography color="text.secondary" sx={{ mb: 2 }}>{shop.remind?.auto ? 'These go out by themselves between 9:00 and 17:00. You can also send them now.' : 'The agent worked out who to remind and wrote the messages. Nothing goes out until you press send.'}</Typography>
    {!on && rows.length > 0 && <Alert severity="warning" sx={{ mb: 2 }}>WhatsApp is not linked, so nothing can be sent.</Alert>}
    {rows.length > 1 && <Button variant="contained" disabled={busy || !on} onClick={() => send()} sx={{ mb: 2 }}>Send all {rows.length}</Button>}
    <Paper>{rows.length === 0 ? <Empty>Everybody who needs a reminder has had one.</Empty> : rows.map((c, i) => <Box key={c.id}>{i > 0 && <Divider />}<Box sx={{ p: 2 }}><Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}><Typography fontWeight={600}>{c.name}</Typography><Plan c={c} /></Box><Typography sx={{ my: 0.75 }}>{c.text}</Typography><Button size="small" disabled={busy || !on} onClick={() => send([c.id])} sx={{ ml: -0.75 }}>Send</Button></Box></Box>)}</Paper></>}</Show>;
}
function Sent() { const q = useLoad('/reminders/sent'); return <Show q={q}>{(rows) => <Paper>{rows.length === 0 ? <Empty>Nothing sent yet.</Empty> : rows.map((r, i) => <Box key={r.id}>{i > 0 && <Divider />}<Box sx={{ p: 2 }}><Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}><Typography fontWeight={600}>{r.name}</Typography><Typography variant="body2" color="text.secondary">{day(r.day)} · {r.by}</Typography></Box><Typography variant="body2" color="text.secondary">{r.text}</Typography></Box></Box>)}</Paper>}</Show>; }
// The words that can stand in { }, what they become, and an example.
const WORDS = [['name', 'First name', 'Rudo'], ['shop', 'Gym name'], ['date', 'Day it ends', 'Thursday, 31 December 2026'], ['price', 'Price of the plan', '$25'], ['owed', 'All they owe', '$65'], ['debt', 'Old debt, if any', 'You also have an old balance of $40.'], ['pay', 'How to pay']];
const KINDS = [['before', 'Before it ends'], ['due', 'On the day it ends'], ['late', 'When it is overdue'], ['debt', 'Only old debt, plan paid']];
function Template({ label, value, original, onChange }) {
  const { shop } = useApp(), box = useRef(null), ex = { ...Object.fromEntries(WORDS.map(([k, , e]) => [k, e])), shop: shop.name, pay: shop.payment ? `How to pay: ${shop.payment.replace(/\.$/, '')}.` : '' };
  const put = (w) => { const el = box.current, at = el?.selectionStart ?? value.length, end = el?.selectionEnd ?? at; onChange(`${value.slice(0, at)}{${w}}${value.slice(end)}`); setTimeout(() => { el?.focus(); el?.setSelectionRange(at + w.length + 2, at + w.length + 2); }, 0); };
  const shown = value.replace(/\{(\w+)\}/g, (m, k) => ex[k] ?? m).replace(/ +([,.!])/g, '$1').replace(/ {2,}/g, ' ').trim();
  return <Box sx={{ pt: 1 }}><TextField label={label} value={value} onChange={(e) => onChange(e.target.value)} multiline minRows={2} inputRef={box} slotProps={{ htmlInput: { maxLength: 600 } }} />
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>{WORDS.map(([k, l]) => <Button key={k} size="small" onClick={() => put(k)} title={`Puts in {${k}}`}>+ {l}</Button>)}{value !== original && <Button size="small" color="inherit" onClick={() => onChange(original)}>Original words</Button>}</Box>
    <Typography variant="body2" color="text.secondary">Example: {shown || 'Empty: the original words are used.'}</Typography></Box>;
}
function Rules() {
  const { shop, type, reload } = useApp(), r = { auto: false, before: 3, again: 7, ...shop.remind };
  return <Paper sx={{ p: { xs: 2, sm: 3 } }}><Form initial={{ auto: r.auto, before: String(r.before), again: String(r.again), texts: Object.fromEntries(KINDS.map(([k]) => [k, shop.texts?.[k] ?? type.remind[k]])) }} save={(f) => api('/shop', { remind: { auto: f.auto, before: f.before, again: f.again }, texts: { ...shop.texts, ...f.texts } }, 'PUT')} onDone={reload}>{(f, set, setF) => <>
    <Box><FormControlLabel control={<Switch checked={f.auto} onChange={set('auto')} />} label="Send reminders by themselves" /><Typography variant="body2" color="text.secondary">Every day between 9:00 and 17:00, slowly, each member at most once a day. Overdue members are reminded four times, then the agent stops.</Typography></Box>
    <Row><TextField label="Days before it ends" value={f.before} onChange={set('before')} /><TextField label="Days between overdue reminders" value={f.again} onChange={set('again')} /></Row>
    <Box><Typography fontWeight={600}>The messages</Typography><Typography variant="body2" color="text.secondary">Write them in your own words. The words in {'{ }'} are filled in for each member; the buttons put them where you are typing.</Typography></Box>
    {KINDS.map(([k, label]) => <Template key={k} label={label} value={f.texts[k]} original={type.remind[k]} onChange={(v) => setF((x) => ({ ...x, texts: { ...x.texts, [k]: v } }))} />)}</>}</Form></Paper>;
}
export default function Reminders({ arg }) {
  const { go, owner } = useApp(), tab = arg === 'sent' || (owner && arg === 'rules') ? arg : 'ready';
  return <><PageHeader title="Reminders" right={owner && tab !== 'rules' && <Button variant="outlined" onClick={() => go('reminders/rules')}>Change the messages</Button>} /><Tabs value={tab} onChange={(_, v) => go(`reminders/${v}`)} sx={{ mb: 2 }}><Tab value="ready" label="Ready to send" /><Tab value="sent" label="Sent" />{owner && <Tab value="rules" label="Messages and timing" />}</Tabs><Box sx={{ maxWidth: 820 }}>{tab === 'ready' ? <Ready /> : tab === 'sent' ? <Sent /> : <Rules />}</Box></>;
}
