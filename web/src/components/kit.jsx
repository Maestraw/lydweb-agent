// Shared parts: page header, search with a round add button, three-dot button, tabbed dialog, coloured text.
import { useState, createContext, useContext } from 'react';
import { Box, TextField, IconButton, Dialog, DialogTitle, DialogContent, Tabs, Tab, Alert, Snackbar, Paper, InputAdornment, CircularProgress, Stack, Button, MenuItem } from '@mui/material';
import { Typography } from './text.jsx';
import AddIcon from '@mui/icons-material/Add';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import { C } from '../theme.js';
import { api } from '../api.js';

export function PageHeader({ title, sub, right }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, mb: 2.5, flexWrap: 'wrap' }}>
      <Box><Typography variant="h5" fontWeight={700}>{title}</Typography>{sub && <Typography color="text.secondary">{sub}</Typography>}</Box>
      {right}
    </Box>
  );
}

export function SearchAdd({ value, onChange, placeholder, onAdd, addLabel, children }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mb: 2 }}>
      <TextField value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} sx={{ bgcolor: '#fff' }} />
      {children}
      {onAdd && <AddButton onClick={onAdd} label={addLabel} />}
    </Box>
  );
}

export const AddButton = ({ onClick, label }) => (
  <IconButton onClick={onClick} aria-label={label} title={label}
    sx={{ bgcolor: C.green, color: '#fff', width: 42, height: 42, flex: 'none', '&:hover': { bgcolor: '#17603C' } }}><AddIcon /></IconButton>
);

export const Dots = ({ onClick, label = 'Open' }) => <IconButton size="small" onClick={onClick} aria-label={label}><MoreVertIcon fontSize="small" /></IconButton>;

/** A dialog with tabs. tabs: [[key, label, render()]] */
export function TabDialog({ open, onClose, title, sub, tabs, initial, maxWidth = 'md' }) {
  const [tab, setTab] = useState(initial || tabs[0][0]);
  const cur = tabs.find((t) => t[0] === tab) || tabs[0];
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth={maxWidth}>
      <DialogTitle sx={{ pr: 6 }}>
        <Typography variant="h6" fontWeight={700} component="div">{title}</Typography>
        {sub && <Typography variant="body2" color="text.secondary" component="div">{sub}</Typography>}
        <IconButton onClick={onClose} sx={{ position: 'absolute', right: 10, top: 10 }} aria-label="Close"><CloseIcon /></IconButton>
      </DialogTitle>
      {tabs.length > 1 && <Tabs value={cur[0]} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{ px: 3, borderBottom: `1px solid ${C.line}` }}>{tabs.map(([k, l]) => <Tab key={k} value={k} label={l} />)}</Tabs>}
      <DialogContent sx={{ pt: '20px !important', minHeight: 260 }}>{cur[2]()}</DialogContent>
    </Dialog>
  );
}

export function SimpleDialog({ open, onClose, title, children, maxWidth = 'sm' }) {
  return <TabDialog open={open} onClose={onClose} title={title} maxWidth={maxWidth} tabs={[['x', title, () => children]]} />;
}

/** Coloured text instead of pills. tone: ok | warn | bad | info | muted */
export function Tone({ tone = 'muted', children, sx }) {
  const color = { ok: C.green, warn: C.amber, bad: C.red, info: C.blue, muted: C.muted }[tone];
  return <Box component="span" sx={{ color, fontWeight: 500, ...sx }}>{children}</Box>;
}

export function Stat({ label, value, note, tone }) {
  return (
    <Paper sx={{ p: 2 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="h5" fontWeight={700} sx={{ my: 0.25, color: tone ? { ok: C.green, warn: C.amber, bad: C.red }[tone] : undefined }}>{value}</Typography>
      {note && <Typography variant="body2" color="text.secondary">{note}</Typography>}
    </Paper>
  );
}

export const Loading = () => <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={28} /></Box>;
export const Empty = ({ children }) => <Box sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>{children}</Box>;
export const Fail = ({ error }) => <Alert severity="error">{error?.message || 'Could not load.'}</Alert>;

export function Show({ q, children }) {
  if (q.error) return <Fail error={q.error} />;
  if (q.data == null) return <Loading />; // also before it was asked for
  return children(q.data);
}

export const Row = ({ children, sx }) => <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={sx}>{children}</Stack>;

// Toast messages
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [t, set] = useState(null);
  return (
    <ToastCtx.Provider value={(message, severity = 'success') => set({ message, severity, key: Date.now() })}>
      {children}
      <Snackbar key={t?.key} open={!!t} autoHideDuration={3500} onClose={() => set(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {t ? <Alert severity={t.severity} variant="filled" onClose={() => set(null)}>{t.message}</Alert> : undefined}
      </Snackbar>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** A form that sends its values and shows what went wrong. fields(f, set) draws the inputs. */
export function Form({ initial, save, onDone, label = 'Save', done = 'Saved', children, extra }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await save(f); if (done) toast(done); onDone?.(r); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} noValidate>
      <Stack spacing={2}>
        {children(f, set, setF)}
        {err && <Alert severity="error">{err}</Alert>}
        <Box sx={{ display: 'flex', justifyContent: extra ? 'space-between' : 'flex-end', alignItems: 'center' }}>{extra}<Button type="submit" variant="contained" disabled={busy}>{label}</Button></Box>
      </Stack>
    </form>
  );
}
export const DateField = ({ slotProps, ...p }) => <TextField type="date" slotProps={{ inputLabel: { shrink: true }, ...slotProps }} {...p} />;
export const Choose = ({ options, ...p }) => <TextField select {...p}>{options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>;
export function Line({ label, children, strong }) {
  return <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.5 }}><Typography color="text.secondary">{label}</Typography><Typography component="div" textAlign="right" fontWeight={strong ? 700 : 400}>{children}</Typography></Box>;
}
/** Asks for a reason before something is cancelled. */
export function Reason({ title, text, label, path, onClose, onDone }) {
  return <SimpleDialog open onClose={onClose} title={title}><Form initial={{ reason: '' }} label={label} done="Cancelled" save={(f) => api(path, f)} onDone={onDone}>{(f, set) => <><Typography>{text}</Typography><TextField label="Reason" value={f.reason} onChange={set('reason')} required autoFocus /></>}</Form></SimpleDialog>;
}
