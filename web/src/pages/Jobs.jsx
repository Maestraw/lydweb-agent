import { useState } from 'react';
import { Box, Paper, TextField, Button, Stack, Alert, FormControlLabel, Checkbox, Tabs, Tab, IconButton, MenuItem } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import { Typography } from '../components/text.jsx';
import { PageHeader, AddButton, Show, Tone, Empty, Form, SimpleDialog, Line, Choose, DateField, Row, useToast } from '../components/kit.jsx';
import { api, useLoad, usd, day, newKey, METHODS } from '../api.js';
import { useApp } from '../ctx.js';

const name = (stages, k) => stages.find((s) => s.key === k)?.label ?? 'Cancelled';

function Lines({ lines, onChange }) {
  const { shop, go } = useApp(), put = (i, f) => onChange(lines.map((l, n) => (n === i ? { ...l, ...f } : l)));
  if (!shop.items.length) return <Alert severity="info" action={<Button onClick={() => go('prices')}>Prices</Button>}>Your price list is empty.</Alert>;
  return (
    <Stack spacing={1}>
      {lines.map((l, i) => <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '1fr 90px 40px', gap: 1 }}>
        <TextField select label="What" value={l.item} onChange={(e) => put(i, { item: e.target.value })}>{shop.items.map((x) => <MenuItem key={x.id} value={x.id}>{x.name}{x.price !== '' ? ` · $${x.price} ${x.unit}` : ''}</MenuItem>)}</TextField>
        <TextField label={shop.items.find((x) => x.id === l.item)?.unit === 'kg' ? 'Kg' : 'How many'} value={l.qty} onChange={(e) => put(i, { qty: e.target.value })} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
        <IconButton aria-label="Remove line" onClick={() => onChange(lines.filter((_, n) => n !== i))}><DeleteIcon fontSize="small" /></IconButton></Box>)}
      <Box><Button onClick={() => onChange([...lines, { item: shop.items[0].id, qty: '1' }])}>Add {lines.length ? 'another' : 'from the price list'}</Button></Box>
    </Stack>
  );
}
const sum = (shop, ls) => ls.reduce((a, l) => { const i = shop.items.find((x) => x.id === l.item); return a + (i?.price ? Math.round(Number(i.price) * 100 * (Number(l.qty) || 0)) : 0); }, 0);

function Edit({ job, onClose, onDone }) {
  const { type, shop } = useApp(), [key] = useState(newKey), [one] = type.jobs.label, gym = !!type.members;
  const initial = job ? { what: job.what, address: job.address, day: job.day ?? '', time: job.time, lines: job.lines.map((l) => ({ item: l.item, qty: String(l.qty), price: l.price == null ? '' : String(l.price / 100) })) } : { phone: '', name: '', what: '', address: '', day: '', time: '', lines: gym ? [] : [{ item: shop.items[0]?.id ?? '', qty: '1' }], stage: type.jobs.stages[1].key };
  return (
    <SimpleDialog open onClose={onClose} title={job ? `Change ${one.toLowerCase()} ${job.no}` : `New ${one.toLowerCase()}`}>
      <Form initial={initial} onDone={onDone} save={(f) => { const b = { ...f, key, lines: f.lines.filter((l) => l.item) }; return job ? api(`/jobs/${job.id}`, b, 'PUT') : api('/jobs', b); }}>
        {(f, set) => <>
          {!job && <Row><TextField label="WhatsApp number" value={f.phone} onChange={set('phone')} placeholder="077…" slotProps={{ htmlInput: { inputMode: 'tel' } }} autoFocus /><TextField label="Name" value={f.name} onChange={set('name')} /></Row>}
          {gym ? <TextField label="What for?" value={f.what} onChange={set('what')} placeholder="Aerobics" /> : <><Lines lines={f.lines} onChange={set('lines')} /><Line label="Total" strong>{usd(sum(shop, f.lines))}</Line><TextField label="Note" value={f.what} onChange={set('what')} placeholder="Blue bag, stain on the collar" /></>}
          <Row><DateField label={type.jobs.when} value={f.day} onChange={set('day')} /><TextField label="Time" value={f.time} onChange={set('time')} placeholder="17:30" /></Row>
          {!gym && <TextField label="Address, when you collect or deliver" value={f.address} onChange={set('address')} />}
        </>}
      </Form>
    </SimpleDialog>
  );
}
function Job({ job: j, onClose, onDone, onEdit }) {
  const { type, link, go } = useApp(), toast = useToast(), stages = type.jobs.stages, at = stages.findIndex((s) => s.key === j.stage), next = j.open ? stages[at + 1] : null, owes = j.total - j.paid;
  const [tell, setTell] = useState(true), [busy, setBusy] = useState(false), [paying, setPaying] = useState(false), [cancel, setCancel] = useState(false), [key] = useState(newKey), words = next && j.messages[next.key];
  const move = async (stage, say) => { setBusy(true); try { const r = await api(`/jobs/${j.id}/move`, { stage, tell: say }); toast(r.told ? 'Done. The customer is being told on WhatsApp.' : r.why ? `Done, but no message was sent: ${r.why}.` : 'Done', r.why ? 'warning' : 'success'); onDone(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  if (paying) return <SimpleDialog open onClose={onClose} title={`Payment for ${type.jobs.label[0].toLowerCase()} ${j.no}`}><Form initial={{ amount: String(owes / 100), method: 'cash', ref: '' }} label="Record payment" done="Payment recorded" save={(f) => api('/pay', { ...f, job: j.id, key })} onDone={onDone}>{(f, set) => <><TextField label="Amount in $" value={f.amount} onChange={set('amount')} autoFocus /><Choose label="How" options={METHODS} value={f.method} onChange={set('method')} /><TextField label="Reference" value={f.ref} onChange={set('ref')} /></>}</Form></SimpleDialog>;
  return (
    <SimpleDialog open onClose={onClose} title={`${type.jobs.label[0]} ${j.no}`}>
      <Typography fontWeight={600}>{j.name}</Typography><Typography color="text.secondary" sx={{ mb: 1 }}>{j.phone}</Typography>
      <Line label="Step" strong>{name(stages, j.stage)}</Line>
      {j.lines.map((l, i) => <Line key={i} label={`${l.qty} ${l.unit === 'each' ? '×' : l.unit} ${l.name}`}>{l.price == null ? 'no price' : usd(Math.round(l.price * l.qty))}</Line>)}
      {j.what && <Line label="Note">{j.what}</Line>}{j.day && <Line label={type.jobs.when}>{day(j.day)} {j.time}</Line>}{j.address && <Line label="Address">{j.address}</Line>}
      {j.total > 0 && <><Line label="Total" strong>{usd(j.total)}</Line><Line label="Paid">{usd(j.paid)}</Line></>}
      {next && <Paper sx={{ p: 2, mt: 2 }}>
        <Button variant="contained" fullWidth size="large" disabled={busy} onClick={() => move(next.key, tell)}>Mark as {next.label.toLowerCase()}</Button>
        {words && <><FormControlLabel sx={{ mt: 1 }} control={<Checkbox checked={tell} onChange={(e) => setTell(e.target.checked)} />} label="Tell the customer on WhatsApp" /><Typography variant="body2" color="text.secondary">{link === 'on' ? `“${words}”` : 'WhatsApp is not linked, so no message will go out.'}</Typography></>}
      </Paper>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>
        {owes > 0 && j.stage !== 'cancelled' && <Button variant="outlined" onClick={() => setPaying(true)}>Record payment</Button>}<Button onClick={onEdit}>Change</Button><Button onClick={() => go(`chats/${j.customer}`)}>Chat</Button>
        {j.open && at > 0 && <Button disabled={busy} onClick={() => move(stages[at - 1].key, false)}>One step back</Button>}
        {j.open && (cancel ? <Button color="error" variant="contained" disabled={busy} onClick={() => move('cancelled', false)}>Yes, cancel it</Button> : <Button color="error" onClick={() => setCancel(true)}>Cancel it</Button>)}
      </Box>
    </SimpleDialog>
  );
}
export default function Jobs() {
  const { type } = useApp(), [all, setAll] = useState(false), [tab, setTab] = useState('open'), q = useLoad(all ? '/jobs?all=1' : '/jobs', 20000), [cur, setCur] = useState(null), [edit, setEdit] = useState(null);
  const now = cur && (q.data?.find((j) => j.id === cur.id) ?? cur); // the newest record, not the one that was clicked
  const stages = type.jobs.stages, done = () => { setCur(null); setEdit(null); q.reload(); };
  return (
    <>
      <PageHeader title={type.jobs.label[1]} right={<AddButton label={`New ${type.jobs.label[0].toLowerCase()}`} onClick={() => setEdit({})} />} />
      <Tabs value={tab} onChange={(_, v) => { setTab(v); setAll(v === 'all'); }} variant="scrollable" sx={{ mb: 2 }}><Tab value="open" label="All open" />{stages.filter((s) => !s.end).map((s) => <Tab key={s.key} value={s.key} label={`${s.label}${q.data && !all ? ` ${q.data.filter((j) => j.stage === s.key).length}` : ''}`} />)}<Tab value="all" label="History" /></Tabs>
      <Show q={q}>{(rows) => { const list = rows.filter((j) => tab === 'all' || tab === 'open' || j.stage === tab); return list.length === 0 ? <Paper><Empty>Nothing here.</Empty></Paper> : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, 1fr)' }, gap: 1.5 }}>{list.map((j) => (
          <Paper key={j.id} component="button" onClick={() => setCur(j)} sx={{ p: 2, textAlign: 'left', font: 'inherit', cursor: 'pointer', '&:hover': { borderColor: 'primary.main' } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}><Typography fontWeight={700}>{j.no}. {j.name}</Typography><Tone tone={j.stage === 'asked' ? 'warn' : j.stage === 'ready' || j.stage === 'booked' ? 'ok' : 'info'}>{name(stages, j.stage)}</Tone></Box>
            <Typography variant="body2" color="text.secondary">{j.lines.map((l) => `${l.qty} ${l.name}`).join(', ') || j.what}</Typography>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}><Typography variant="body2">{day(j.day)} {j.time}</Typography>{j.total > 0 && <Tone tone={j.paid < j.total ? 'warn' : 'ok'} sx={{ fontSize: 14 }}>{j.paid < j.total ? `Owes ${usd(j.total - j.paid)}` : 'Paid'}</Tone>}</Box>
          </Paper>))}</Box>); }}</Show>
      {cur && <Job key={now.stage} job={now} onClose={() => setCur(null)} onDone={done} onEdit={() => { setEdit(now); setCur(null); }} />}
      {edit && <Edit job={edit.id ? edit : null} onClose={() => setEdit(null)} onDone={done} />}
    </>
  );
}
