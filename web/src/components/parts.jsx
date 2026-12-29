// The parts of the setup, used when a business starts and again later under Agent and Prices.
import { useEffect, useState } from 'react';
import { Box, TextField, Button, Stack, IconButton, Alert, MenuItem, Paper, Autocomplete, Avatar, FormControlLabel, Checkbox } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import { Typography } from './text.jsx';
import { api } from '../api.js';

export function About({ f, set, type }) {
  const extra = (k) => (e) => set('extra')({ ...f.extra, [k]: e.target.value });
  return (
    <>
      <TextField label="Name of the business" value={f.name} onChange={set('name')} required />
      <TextField label="What do you do?" value={f.about} onChange={set('about')} multiline minRows={2} helperText="One or two sentences, the way you would tell a customer" />
      <TextField label="Where are you?" value={f.address} onChange={set('address')} helperText="All your shops, with something people know nearby" multiline />
      <TextField label="Opening times" value={f.hours} onChange={set('hours')} placeholder="Mon to Fri 8:00 to 17:00, Sat 8:00 to 13:00, closed Sunday" multiline />
      <TextField label="How can people pay?" value={f.payment} onChange={set('payment')} placeholder="Cash, EcoCash (merchant code), bank" multiline />
      {type.fields.map((x) => <TextField key={x.key} label={x.label} value={f.extra?.[x.key] ?? ''} onChange={extra(x.key)} helperText={x.hint} multiline={!!x.long} minRows={x.long ? 2 : undefined} />)}
    </>
  );
}

/** Who takes over when a customer wants a person. */
export function Takeover({ f, set }) {
  return (
    <>
      <TextField label="Name of the person" value={f.alertName} onChange={set('alertName')} placeholder="Tariro" helperText="The agent tells the customer that this person will reply" slotProps={{ htmlInput: { maxLength: 40 } }} />
      <TextField label="Their WhatsApp number" value={f.alert} onChange={set('alert')} placeholder="077…" helperText="They get a message with who it is and what they need. Use another number than the ones the agent answers." />
      <FormControlLabel control={<Checkbox checked={!!f.alertShare} onChange={(e) => set('alertShare')(e.target.checked)} />} label="Customers who ask for a person also get this number, to call when it is urgent" />
    </>
  );
}
export function Items({ items, onChange, type }) {
  const put = (i, k) => (e) => onChange(items.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)));
  return (
    <Stack spacing={1.5}>
      {items.map((x, i) => (
        <Box key={x.id ?? i} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr 40px', sm: '1fr 110px 130px 40px' }, gap: 1, alignItems: 'center' }}>
          <TextField label="Name" value={x.name} onChange={put(i, 'name')} sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }} />
          <TextField label="Price in $" value={x.price} onChange={put(i, 'price')} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
          <TextField select label="For" value={x.unit} onChange={put(i, 'unit')}>{type.items.units.map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}</TextField>
          <IconButton aria-label={`Remove ${x.name || 'line'}`} onClick={() => onChange(items.filter((_, n) => n !== i))}><DeleteIcon fontSize="small" /></IconButton>
        </Box>
      ))}
      <Box><Button onClick={() => onChange([...items, { name: '', price: '', unit: type.items.units[0] }])}>Add {type.items.one}</Button></Box>
      <Typography variant="body2" color="text.secondary">Leave a price empty when it depends. The agent then asks your team and never guesses.</Typography>
    </Stack>
  );
}

const small = (file) => new Promise((ok, no) => {
  const read = (b) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); };
  if (file.type === 'application/pdf') return read(file);
  const img = new Image(); img.onerror = () => no(new Error('That picture could not be opened.'));
  img.onload = () => { const s = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * s; c.height = img.height * s; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.toBlob(read, 'image/jpeg', 0.85); URL.revokeObjectURL(img.src); };
  img.src = URL.createObjectURL(file); return undefined;
});
/** The owner types the name and picks their own page by its photo. */
function FacebookPage({ kind, busy, onPick }) {
  const [q, setQ] = useState(''), [r, setR] = useState({ q: '', list: [], err: '' }), [open, setOpen] = useState(false), ask = q.trim(), wait = ask.length >= 3 && r.q !== ask;
  useEffect(() => {
    if (ask.length < 3) return undefined;
    let on = true; const t = setTimeout(() => api(`/facebook?kind=${kind}&q=${encodeURIComponent(ask)}`).then((list) => on && setR({ q: ask, list, err: '' }), (e) => on && setR({ q: ask, list: [], err: e.message })), 350);
    return () => { on = false; clearTimeout(t); };
  }, [ask, kind]);
  return (
    <Autocomplete options={ask.length < 3 || (wait && !(r.q && ask.startsWith(r.q))) ? [] : r.list} filterOptions={(x) => x} getOptionLabel={(o) => o.name} getOptionKey={(o) => o.id} isOptionEqualToValue={(a, b) => a.id === b.id} disabled={busy} loading={wait} forcePopupIcon={false}
      open={open && ask.length >= 3} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} loadingText="Looking…" noOptionsText={r.err || 'Not found. Open your page on Facebook, copy its link and paste it here.'}
      onInputChange={(_, v) => setQ(v)} onChange={(_, o) => { if (o) onPick(o); }}
      renderOption={({ key, ...p }, o) => <Box component="li" key={key} {...p} sx={{ gap: 1.5 }}>
        <Avatar src={o.photo || undefined} alt="" slotProps={{ img: { referrerPolicy: 'no-referrer' } }} sx={{ width: 48, height: 48 }}>{o.name[0]}</Avatar>
        <Box sx={{ minWidth: 0 }}><Typography fontWeight={600}>{o.name}</Typography><Typography variant="body2" color="text.secondary" noWrap>{o.where}</Typography></Box></Box>}
      renderInput={(p) => <TextField {...p} label="Your Facebook page" helperText="Type the name of your business, or paste the link of your page" sx={{ '& .MuiInputBase-root': { bgcolor: '#fff' } }} />} />
  );
}
/** Fills the setup in from a Facebook page, a website, a flyer or a price list. */
export function ReadIn({ kind, onFound }) {
  const [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null);
  const go = async (body) => { setBusy(true); setMsg(null); try { const r = await api('/extract', { type: kind, ...await body() }); onFound(r); setMsg(r.little ? ['info', 'Facebook only gave us the name and address. Please fill in the rest.'] : ['success', 'Filled in below. Please check every line: it can read things wrong.']); } catch (e) { setMsg(['error', e.message]); } finally { setBusy(false); } };
  return (
    <Paper sx={{ p: 2, bgcolor: '#F5F9FF' }}>
      <Typography fontWeight={600}>Save time: let it read what you have</Typography>
      <Box sx={{ mt: 1.5 }}><FacebookPage kind={kind} busy={busy} onPick={(o) => go(async () => ({ facebook: o.id }))} /></Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1.5 }}>
        <TextField label="Your website" value={url} onChange={(e) => setUrl(e.target.value)} sx={{ bgcolor: '#fff' }} />
        <Button variant="outlined" disabled={busy || !url.trim()} onClick={() => go(async () => ({ url }))} sx={{ flex: 'none' }}>Read it</Button>
        <Button variant="outlined" component="label" disabled={busy} sx={{ flex: 'none' }}>Flyer or PDF<input type="file" hidden accept="image/*,application/pdf" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) go(async () => ({ file: await small(f) })); }} /></Button>
      </Stack>
      {busy && <Typography variant="body2" sx={{ mt: 1 }}>Reading…</Typography>}
      {msg && <Alert severity={msg[0]} sx={{ mt: 1.5 }}>{msg[1]}</Alert>}
    </Paper>
  );
}
/** Puts what was found over what is there, but never empties anything. */
export const merge = (f, r) => ({ ...f, ...Object.fromEntries(['name', 'about', 'address', 'hours', 'payment'].filter((k) => r[k]).map((k) => [k, r[k]])), extra: { ...f.extra, ...Object.fromEntries(Object.entries(r.extra ?? {}).filter(([, v]) => v)) }, items: r.items?.length ? r.items : f.items });
