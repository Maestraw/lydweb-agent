import { useState } from 'react';
import { Box, Paper, IconButton, Button } from '@mui/material';
import BackIcon from '@mui/icons-material/ChevronLeft';
import NextIcon from '@mui/icons-material/ChevronRight';
import { Typography } from '../components/text.jsx';
import { PageHeader, Show, Line } from '../components/kit.jsx';
import { useLoad, usd, inCash, day } from '../api.js';
import { printPage } from '../phone.js';
import { useApp } from '../ctx.js';
import { C } from '../theme.js';

const name = (m, month = 'long') => new Date(`${m}-01T12:00:00`).toLocaleDateString('en-GB', { month, year: month === 'long' ? 'numeric' : undefined });
const move = (m, n) => { const [y, x] = m.split('-').map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7); };
const Part = ({ title, children }) => <Box sx={{ mb: 3, breakInside: 'avoid' }}><Typography fontWeight={700} sx={{ mb: 0.75 }}>{title}</Typography>{children}</Box>;

export default function Reports() {
  const { today, shop } = useApp(), now = today.slice(0, 7), [month, setMonth] = useState(now), q = useLoad(`/report/${month}`);
  return <>
    <PageHeader title="Monthly report" right={<Box sx={{ display: 'flex', alignItems: 'center' }}><IconButton aria-label="Month before" onClick={() => setMonth(move(month, -1))}><BackIcon /></IconButton><Typography fontWeight={600} sx={{ minWidth: 140, textAlign: 'center' }}>{name(month)}</Typography><IconButton aria-label="Month after" disabled={month === now} onClick={() => setMonth(move(month, 1))}><NextIcon /></IconButton></Box>} />
    <Show q={q}>{(r) => { const most = Math.max(1, ...r.months.map((m) => m.total)), rows = (l) => (l.length ? l.map((x) => <Line key={x.name} label={`${x.name} (${x.n})`}>{usd(x.total)}</Line>) : <Typography color="text.secondary">No payments this month.</Typography>); return <Box sx={{ maxWidth: 820 }}>
      <Paper className="printable" sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" fontWeight={700}>{shop.name}</Typography><Typography color="text.secondary" sx={{ mb: 2.5 }}>{name(month)}</Typography>
        <Part title="The month"><Line label="Money taken" strong>{usd(r.taken)}</Line><Line label="Payments">{r.payments}</Line>
          {r.stood ? <><Line label={`Members on ${day(r.stood.day)}`}>{r.stood.members}</Line><Line label={`Overdue on ${day(r.stood.day)}`}>{usd(r.stood.owed)} from {r.stood.over}</Line></> : <Line label="Members and overdue">Not recorded then</Line>}
          <Line label="Joined">{r.joined}</Line><Line label="Left">{r.left}</Line><Line label="Reminders sent">{r.reminders}</Line></Part>
        <Part title="Money taken, last 6 months"><Box role="table">{r.months.map((m) => <Box role="row" key={m.month} title={`${name(m.month)}: ${usd(m.total)}`} sx={{ display: 'grid', gridTemplateColumns: '44px 1fr 92px', alignItems: 'center', gap: 1, py: 0.6 }}>
          <Typography role="cell" variant="body2" color="text.secondary">{name(m.month, 'short')}</Typography><Box role="cell">{m.total > 0 && <Box sx={{ height: 14, width: `${(m.total / most) * 100}%`, minWidth: 3, bgcolor: C.blue, borderRadius: '0 4px 4px 0', printColorAdjust: 'exact' }} />}</Box><Typography role="cell" variant="body2" textAlign="right" fontWeight={m.month === month ? 700 : 400}>{usd(m.total)}</Typography></Box>)}</Box></Part>
        <Part title="How it was paid">{rows(r.methods)}</Part>{r.currencies.some((x) => x.key !== 'USD') && <Part title="In which currency">{r.currencies.map((x) => <Line key={x.key} label={`${x.name} (${x.n})`}>{inCash({ currency: x.key, given: x.given, amount: x.total })}</Line>)}</Part>}<Part title="By plan">{rows(r.plans)}</Part>
      </Paper><Button sx={{ mt: 1.5 }} onClick={() => printPage(`${shop.name} ${name(month)}`)}>Print or save as PDF</Button></Box>; }}</Show>
  </>;
}
