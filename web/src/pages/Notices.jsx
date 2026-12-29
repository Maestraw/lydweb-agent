import { useState } from 'react';
import { Box, Paper, TextField, Button, Divider, ListItemButton } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { PageHeader, AddButton, Empty, Form, SimpleDialog, Choose, DateField, Tone, useToast } from '../components/kit.jsx';
import { api, useLoad, day } from '../api.js';
import { useApp } from '../ctx.js';

const TO = { all: 'All members', ok: 'Paid-up members', over: 'Overdue members' };
function Notice({ n, onClose }) {
  const { reload, link } = useApp(), reach = useLoad('/notices/reach'), toast = useToast(), [mode, setMode] = useState(n.id ? '' : 'edit'), [busy, setBusy] = useState(false), many = reach.data?.[n.to];
  const act = async (fn, words) => { setBusy(true); try { toast(words(await fn())); await reload(); onClose(); } catch (e) { toast(e.message, 'error'); setBusy(false); } };
  if (mode === 'edit') return <SimpleDialog open onClose={onClose} title={n.id ? 'Change notice' : 'Write a notice'}><Form initial={{ title: n.title ?? '', body: n.body ?? '', to: n.to ?? 'all', until: n.until ?? '' }} label={n.id ? 'Save' : 'Publish'} done={n.id ? 'Saved' : 'Published'} save={(f) => api(n.id ? `/notices/${n.id}` : '/notices', f, n.id ? 'PUT' : 'POST')} onDone={async () => { await reload(); onClose(); }}>{(f, set) => <>
    <TextField label="Title" value={f.title} onChange={set('title')} autoFocus /><TextField label="Notice" value={f.body} onChange={set('body')} multiline minRows={3} /><Choose label="Who is it for" options={Object.entries(TO).map(([k, l]) => [k, reach.data ? `${l} (${reach.data[k]})` : l])} value={f.to} onChange={set('to')} /><DateField label="Counts until" value={f.until} onChange={set('until')} helperText="After this day the agent no longer mentions it. Empty: until you take it down." />
    <Typography variant="body2" color="text.secondary">The agent knows notices for all members and uses them in its answers. Sending it to everybody on WhatsApp is a separate step.</Typography></>}</Form></SimpleDialog>;
  return <SimpleDialog open onClose={onClose} title={n.title}><Typography sx={{ whiteSpace: 'pre-wrap', mb: 1 }}>{n.body}</Typography><Typography variant="body2" color="text.secondary">{TO[n.to]} · {day(n.day)}{n.until && ` · until ${day(n.until)}`}</Typography>{n.sentOn && <Tone tone="ok">Sent to {n.sent} on {day(n.sentOn)}</Tone>}
    {mode === 'send' && <Typography sx={{ mt: 2 }}>This sends a WhatsApp message to {many ?? '…'} {many === 1 ? 'member' : 'members'}, one by one, a few each minute. It cannot be taken back.</Typography>}
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>{!n.sentOn && (mode === 'send' ? <Button variant="contained" disabled={busy || !many} onClick={() => act(() => api(`/notices/${n.id}/send`, {}), (r) => `Being sent to ${r.sent}${r.skipped.length ? `, ${r.skipped.length} left out` : ''}`)}>Yes, send it</Button> : <Button variant="contained" disabled={link !== 'on'} onClick={() => setMode('send')}>{link === 'on' ? 'Send on WhatsApp' : 'Link WhatsApp to send'}</Button>)}<Button onClick={() => setMode('edit')}>Change</Button><Button color="error" disabled={busy} onClick={() => act(() => api(`/notices/${n.id}`, undefined, 'DELETE'), () => 'Taken down')}>Take down</Button></Box></SimpleDialog>;
}
export default function Notices() {
  const { shop, today } = useApp(), [cur, setCur] = useState(null), rows = shop.notices ?? [];
  return <><PageHeader title="Notices" sub="Holidays, new classes, changed hours" right={<AddButton label="Write a notice" onClick={() => setCur({})} />} /><Paper sx={{ maxWidth: 820 }}>{rows.length === 0 ? <Empty>Nothing published yet.</Empty> : rows.map((n, i) => <Box key={n.id}>{i > 0 && <Divider />}<ListItemButton onClick={() => setCur(n)} sx={{ display: 'block', py: 1.5 }}><Typography fontWeight={600}>{n.title}</Typography><Typography variant="body2" color="text.secondary" noWrap>{n.body}</Typography><Typography variant="body2"><Tone tone={n.until && n.until < today ? 'muted' : 'info'}>{n.until && n.until < today ? `Over since ${day(n.until)}` : `${TO[n.to]} · ${day(n.day)}`}</Tone>{n.sentOn && ` · sent to ${n.sent}`}</Typography></ListItemButton></Box>)}</Paper>{cur && <Notice n={cur} onClose={() => setCur(null)} />}</>;
}
