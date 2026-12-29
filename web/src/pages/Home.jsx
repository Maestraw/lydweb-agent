import { Box, Paper, Alert, Button, ListItemButton, Divider } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Stat, Tone, Empty } from '../components/kit.jsx';
import { useLoad, usd, ago, day } from '../api.js';
import { useApp } from '../ctx.js';

/** What a gym owner looks at first: who owes, and whose membership is about to end. */
function Members() {
  const { go, shop } = useApp(), q = useLoad('/members/overview', 120000), people = (n) => `${n} member${n === 1 ? '' : 's'}`;
  const list = (title, rows, empty, side) => <Box><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>{title}</Typography><Paper>{rows.length === 0 ? <Empty>{empty}</Empty> : rows.slice(0, 6).map((c, i) => <Box key={c.id}>{i > 0 && <Divider />}<ListItemButton onClick={() => go(`customers/${c.id}`)} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}><Box><Typography fontWeight={600}>{c.name}</Typography><Typography variant="body2" color="text.secondary">{c.state === 'over' ? `Ended ${day(c.paidUntil)}` : c.owed ? 'Old debt' : `Ends ${day(c.paidUntil)}`}{c.state === 'over' && c.debt > 0 && `, with ${usd(c.debt)} old debt`}</Typography></Box>{side(c)}</ListItemButton></Box>)}{rows.length > 6 && <Box sx={{ p: 1 }}><Button onClick={() => go('customers')}>See all {rows.length}</Button></Box>}</Paper></Box>;
  return <Show q={q}>{(d) => <>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 2 }}>
      <Stat label="Overdue" value={usd(d.owed)} note={people(d.over)} tone={d.over ? 'bad' : 'ok'} /><Stat label="Paid up" value={`${d.members - d.over} of ${d.members}`} note="members" /><Stat label="Taken this month" value={usd(d.taken)} /><Stat label="End within a week" value={d.ending.length} note={people(d.ending.length)} />
    </Box>
    {d.remind > 0 && !shop.remind?.auto && <Alert severity="info" sx={{ mb: 2 }} action={<Button onClick={() => go('reminders')}>Look</Button>}>{people(d.remind)} should get a reminder today.</Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2, mb: 3 }}>{list('Overdue accounts', d.late, 'Nobody is overdue.', (c) => <Tone tone="bad">{usd(c.owed)}</Tone>)}{list('Ending soon', d.ending, 'Nothing ends in the next 7 days.', (c) => (c.price ? <Typography>{usd(c.price)}</Typography> : null))}</Box>
  </>}</Show>;
}
export default function Home() {
  const { shop, type, go, owner, ...app } = useApp(), q = useLoad('/home', 15000), link = q.data?.link ?? app.link, on = q.data?.on ?? shop.on, numbers = q.data?.numbers ?? app.numbers, off = link === 'on' ? numbers.filter((n) => n.state !== 'on') : [];
  const word = shop.held ? 'Paused' : link === 'on' && on ? 'The agent is answering on WhatsApp' : link === 'away' ? 'WhatsApp is connecting again…' : link !== 'on' ? 'WhatsApp is not linked' : 'The agent is switched off';
  return (
    <>
      <PageHeader title={shop.name} sub={<Tone tone={link === 'on' && on && !shop.held ? 'ok' : 'warn'}>{word}</Tone>} right={owner && (link === 'off' || (link === 'on' && !on)) && <Button variant="contained" onClick={() => go('agent')}>{link === 'on' ? 'Switch it on' : 'Link WhatsApp'}</Button>} />
      {shop.held && <Alert severity="error" sx={{ mb: 2 }}>Your Lydweb Agent subscription is paused: the agent does not answer and nothing is sent. Please contact Lydweb.</Alert>}
      {off.length > 0 && <Alert severity="warning" sx={{ mb: 2 }} action={owner && <Button onClick={() => go('agent')}>Look</Button>}>Not connected: {off.map((n) => n.name || n.phone || 'a WhatsApp number').join(', ')}. Messages to {off.length > 1 ? 'these numbers' : 'this number'} do not reach the agent now.</Alert>}
      <Show q={q}>{(d) => <>
        {d.replies >= d.limit * 0.8 && <Alert severity="warning" sx={{ mb: 2 }}>The agent has used {d.replies} of its {d.limit} replies this month.{d.replies >= d.limit ? ' It has stopped until the 1st.' : ''}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 3 }}>
          <Stat label="Chats today" value={d.chatsToday} />
          <Stat label={`Open ${type.jobs.label[1].toLowerCase()}`} value={d.openJobs} />
          <Stat label="Paid today" value={usd(d.paid)} />
          <Stat label={type.customer[1]} value={d.customers} />
        </Box>
        {type.members && <Members />}
        <Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Needs you</Typography>
        <Paper>{d.needs.length === 0 ? <Empty>Nothing now. The agent puts things here that it cannot do itself.</Empty> : d.needs.map((c, i) => (
          <Box key={c.id}>{i > 0 && <Divider />}<ListItemButton onClick={() => go(`chats/${c.id}`)} sx={{ py: 1.5, display: 'block' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}><Typography fontWeight={600}>{c.name || c.phone || 'Unknown'}</Typography><Typography variant="body2" color="text.secondary">{ago(c.at)}</Typography></Box>
            <Typography variant="body2" color="text.secondary">{c.needs}</Typography></ListItemButton></Box>))}</Paper>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>{d.replies} of {d.limit} agent replies used this month</Typography>
      </>}</Show>
    </>
  );
}
