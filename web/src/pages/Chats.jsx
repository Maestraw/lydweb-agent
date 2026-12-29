import { useEffect, useRef, useState } from 'react';
import { Box, Paper, TextField, Button, IconButton, ListItemButton, Divider, Alert, Badge, MenuItem, useMediaQuery } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import BackIcon from '@mui/icons-material/ArrowBack';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Tone, Empty, Loading, useToast } from '../components/kit.jsx';
import { api, useLoad, ago, newKey } from '../api.js';
import { useApp } from '../ctx.js';
import { C } from '../theme.js';

/** Which of the business's numbers a chat is on. Empty when there is only one. */
const viaOf = (numbers, c) => { if (numbers.length < 2) return ''; const n = numbers.find((x) => x.id === c.link); return n ? n.name || n.phone : ''; };
const WHO = { agent: 'Agent', person: 'Your team', shop: 'Sent by the portal' };
export function Bubble({ m }) {
  const theirs = m.who === 'customer';
  return (
    <Box sx={{ alignSelf: theirs ? 'flex-start' : 'flex-end', maxWidth: '82%', bgcolor: theirs ? '#fff' : m.who === 'agent' ? '#E3F3E8' : '#E8F0FA', border: `1px solid ${C.line}`, borderRadius: 2.5, px: 1.5, py: 1 }}>
      {!theirs && <Typography fontSize={12} color="text.secondary" fontWeight={600}>{m.by ? `${WHO[m.who]}: ${m.by}` : WHO[m.who]}</Typography>}
      {m.file && <Typography variant="body2" fontWeight={600}>{m.file}</Typography>}
      <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</Typography>
      <Typography fontSize={12} color="text.secondary" textAlign="right">{ago(m.at)}{!theirs && m.state === 'waiting' ? ' · sending' : ''}{m.state === 'failed' && <Tone tone="bad"> · not sent: {m.error}</Tone>}</Typography>
    </Box>
  );
}
function Chat({ id, onBack }) {
  const q = useLoad(`/chats/${id}`, 3000, (d) => !d.messages.some((m) => m.state === 'waiting' || m.state === 'sending')), { chats, numbers } = useApp(), toast = useToast(), [text, setText] = useState(''), [busy, setBusy] = useState(false), end = useRef(null), key = useRef(newKey());
  const c = q.data, n = c?.messages.length;
  useEffect(() => { const b = end.current; if (b) b.scrollTop = b.scrollHeight; }, [n, id]);
  useEffect(() => { if (c?.unread) api(`/chats/${id}/read`, {}).then(chats.reload).catch(() => {}); }, [id, c?.unread]); // eslint-disable-line
  const act = async (fn) => { setBusy(true); try { await fn(); q.reload(); chats.reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const send = (e) => { e.preventDefault(); if (text.trim() && !busy) act(async () => { await api(`/chats/${id}/send`, { text, key: key.current }); key.current = newKey(); setText(''); }); };
  if (q.error && !c) return <Alert severity="error">{q.error.message}</Alert>;
  if (!c) return <Loading />;
  const mine = c.paused || c.personal || c.stopped;
  return (
    <Paper sx={{ display: 'flex', flexDirection: 'column', height: { xs: 'calc(100vh - 90px)', md: 'calc(100vh - 150px)' }, overflow: 'hidden' }}>
      <Box sx={{ p: 1.5, display: 'flex', alignItems: 'center', gap: 1, borderBottom: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
        {onBack && <IconButton onClick={onBack} aria-label="Back"><BackIcon /></IconButton>}
        <Box sx={{ flex: 1, minWidth: 140 }}><Typography fontWeight={700}>{c.name || c.phone || 'Unknown'}</Typography>
          <Typography variant="body2" color="text.secondary">{c.personal ? 'Private: the agent keeps out and nothing new is kept' : c.stopped ? 'Asked for no more messages' : c.paused ? 'The agent is off in this chat' : c.busy ? 'The agent is writing…' : 'The agent answers'}{c.name && c.phone ? ` · ${c.phone}` : ''}{viaOf(numbers, c) && ` · on ${viaOf(numbers, c)}`}</Typography></Box>
        {!c.personal && !c.paused && <Button size="small" disabled={busy} onClick={() => act(() => api(`/chats/${id}/hand`, { to: 'private' }))}>It is private</Button>}
        <Button size="small" variant="outlined" disabled={busy} onClick={() => act(() => api(`/chats/${id}/hand`, { to: mine ? 'agent' : 'me' }))}>{mine ? 'Switch the agent on' : 'Switch the agent off'}</Button>
      </Box>
      {c.needs && <Alert severity="warning" sx={{ borderRadius: 0 }}>{c.needs}</Alert>}
      <Box ref={end} sx={{ flex: 1, overflowY: 'auto', p: 2, display: 'flex', flexDirection: 'column', gap: 1, bgcolor: C.bg }}>{c.messages.map((m) => <Bubble key={m.id} m={m} />)}</Box>
      <Box component="form" onSubmit={send} sx={{ p: 1.5, display: 'flex', gap: 1, borderTop: `1px solid ${C.line}` }}>
        <TextField value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" multiline maxRows={4} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} slotProps={{ htmlInput: { 'aria-label': 'Write a message' } }} />
        <IconButton type="submit" color="primary" disabled={busy || !text.trim()} aria-label="Send"><SendIcon /></IconButton>
      </Box>
    </Paper>
  );
}
export default function Chats({ arg }) {
  const { chats, go, numbers } = useApp(), [on, setOn] = useState(''), small = useMediaQuery('(max-width:900px)'), [find, setFind] = useState('');
  if (small && arg) return <Chat key={arg} id={arg} onBack={() => go('chats')} />;
  const s = find.trim().toLowerCase();
  return (
    <>
      <PageHeader title="Chats" />
      <Show q={chats}>{(all) => { const list = all.filter((c) => (!on || c.link === on) && (!s || `${c.name} ${c.phone}`.toLowerCase().includes(s))); return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '340px 1fr' }, gap: 2 }}>
          <Box>
            <TextField placeholder="Find a name or number" value={find} onChange={(e) => setFind(e.target.value)} sx={{ mb: 1.5, bgcolor: '#fff' }} />
            {numbers.length > 1 && <TextField select label="Number" value={on} onChange={(e) => setOn(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} sx={{ mb: 1.5, bgcolor: '#fff' }}><MenuItem value="">All numbers</MenuItem>{numbers.map((n) => <MenuItem key={n.id} value={n.id}>{n.name || n.phone || 'New number'}</MenuItem>)}</TextField>}
            <Paper sx={{ maxHeight: { md: 'calc(100vh - 205px)' }, overflowY: 'auto' }}>{list.length === 0 ? <Empty>{all.length ? 'Nobody here.' : 'No chats yet. They show here as soon as customers write.'}</Empty> : list.map((c, i) => (
              <Box key={c.id}>{i > 0 && <Divider />}<ListItemButton selected={c.id === arg} onClick={() => go(`chats/${c.id}`)} sx={{ display: 'block', py: 1.25 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}><Typography fontWeight={c.unread ? 700 : 500} sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name || c.phone || 'Unknown'}</Typography><Typography variant="body2" color="text.secondary" sx={{ flex: 'none' }}>{ago(c.last)}</Typography></Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, alignItems: 'center' }}><Typography variant="body2" color="text.secondary" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.preview}</Typography><Badge badgeContent={c.unread} color="success" sx={{ mr: 1 }} /></Box>
                {viaOf(numbers, c) && <Typography fontSize={13} color="text.secondary">{viaOf(numbers, c)}</Typography>}
                {c.needs ? <Tone tone="warn" sx={{ fontSize: 13 }}>Needs you</Tone> : c.paused ? <Tone tone="info" sx={{ fontSize: 13 }}>Agent off</Tone> : c.personal ? <Tone sx={{ fontSize: 13 }}>Private</Tone> : null}
              </ListItemButton></Box>))}</Paper>
          </Box>
          {!small && (arg ? <Chat key={arg} id={arg} /> : <Paper sx={{ display: 'grid', placeItems: 'center', minHeight: 300 }}><Empty>Choose a chat</Empty></Paper>)}
        </Box>); }}</Show>
    </>
  );
}
