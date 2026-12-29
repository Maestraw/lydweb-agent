import { useState } from 'react';
import { Box, Paper, TextField, Button, Divider, ListItemButton, Tabs, Tab, FormControlLabel, Checkbox } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Form, SimpleDialog, Choose, Tone, AddButton } from '../components/kit.jsx';
import { api, useLoad, ago } from '../api.js';
import { useApp } from '../ctx.js';

function Messages() {
  const { shop, type, reload } = useApp(), all = [...type.jobs.stages.filter((s) => s.tell).map((s) => [s.key, `When it is ${s.label.toLowerCase()}`, s.tell]), ...(type.reminder ? [['reminder', 'Membership reminder', type.reminder]] : [])];
  return <Paper sx={{ p: { xs: 2, sm: 3 } }}><Form initial={{ alert: shop.alert ?? '', pauseHours: String(shop.pauseHours), texts: Object.fromEntries(all.map(([k, , t]) => [k, shop.texts?.[k] ?? t])) }} save={(f) => api('/shop', f, 'PUT')} onDone={reload}>{(f, set) => <>
    <TextField label="Your own WhatsApp number, for alerts" value={f.alert} onChange={set('alert')} placeholder="077…" helperText="When the agent needs a person, you get a WhatsApp message here. It must be another number than the one of the business." />
    <TextField label="Hours the agent keeps quiet after you wrote in a chat" value={f.pauseHours} onChange={set('pauseHours')} />
    <Typography fontWeight={600}>Messages to customers</Typography><Typography variant="body2" color="text.secondary">The words in {'{ }'} are filled in for each customer.</Typography>
    {all.map(([k, label]) => <TextField key={k} label={label} value={f.texts[k]} onChange={(e) => set('texts')({ ...f.texts, [k]: e.target.value })} multiline />)}</>}</Form></Paper>;
}
function Team() {
  const q = useLoad('/team'), { me } = useApp(), [cur, setCur] = useState(null);
  return <><Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}><AddButton label="Add somebody" onClick={() => setCur({})} /></Box>
    <Show q={q}>{(rows) => <Paper>{rows.map((u, i) => <Box key={u.id}>{i > 0 && <Divider />}<ListItemButton onClick={() => setCur(u)} sx={{ justifyContent: 'space-between' }}><Box><Typography fontWeight={600}>{u.name}</Typography><Typography variant="body2" color="text.secondary">{u.login}</Typography></Box><Tone tone={u.active ? 'info' : 'muted'}>{u.active ? (u.role === 'owner' ? 'Owner' : 'Staff') : 'Closed'}</Tone></ListItemButton></Box>)}</Paper>}</Show>
    {cur && <SimpleDialog open onClose={() => setCur(null)} title={cur.id ? cur.name : 'Add somebody'}><Form initial={{ name: cur.name ?? '', login: cur.login ?? '', password: '', role: cur.role ?? 'staff', active: cur.active ?? true }} save={(f) => (cur.id ? api(`/team/${cur.id}`, { name: f.name, role: f.role, active: f.active, ...(f.password && { password: f.password }) }, 'PUT') : api('/team', f))} onDone={() => { setCur(null); q.reload(); }}>{(f, set) => <>
      <TextField label="Name" value={f.name} onChange={set('name')} autoFocus />{!cur.id && <TextField label="Email or phone number" value={f.login} onChange={set('login')} helperText="They sign in with it" />}<Choose label="May do" options={[['staff', 'Staff: chats, customers and work'], ['owner', 'Owner: everything']]} value={f.role} onChange={set('role')} /><TextField label={cur.id ? 'New password (empty: no change)' : 'Password'} type="password" value={f.password} onChange={set('password')} autoComplete="new-password" />{cur.id && cur.id !== me.id && <FormControlLabel control={<Checkbox checked={f.active} onChange={set('active')} />} label="May sign in" />}</>}</Form></SimpleDialog>}</>;
}
function History() { const q = useLoad('/log'); return <Show q={q}>{(rows) => <Paper sx={{ p: 2 }}>{rows.length ? rows.map((r) => <Box key={r.id} sx={{ display: 'flex', gap: 2, py: 0.5 }}><Typography variant="body2" color="text.secondary" sx={{ width: 60, flex: 'none' }}>{ago(r.at)}</Typography><Typography variant="body2">{r.who}: {r.what}</Typography></Box>) : 'Nothing yet.'}</Paper>}</Show>; }
export default function Settings({ arg }) {
  const { go } = useApp(), tab = ['messages', 'team', 'history'].includes(arg) ? arg : 'messages';
  return <><PageHeader title="Settings" /><Tabs value={tab} onChange={(_, v) => go(`settings/${v}`)} sx={{ mb: 2 }}><Tab value="messages" label="Messages" /><Tab value="team" label="Team" /><Tab value="history" label="History" /></Tabs><Box sx={{ maxWidth: 820 }}>{tab === 'messages' ? <Messages /> : tab === 'team' ? <Team /> : <History />}</Box></>;
}
