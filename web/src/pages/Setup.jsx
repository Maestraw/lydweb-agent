import { useEffect, useState } from 'react';
import { Box, Paper, TextField, Button, Stack, Alert, Stepper, Step, StepLabel, ButtonBase, useMediaQuery } from '@mui/material';
import LaundryIcon from '@mui/icons-material/LocalLaundryServiceOutlined';
import GymIcon from '@mui/icons-material/FitnessCenterOutlined';
import ShopIcon from '@mui/icons-material/StorefrontOutlined';
import { Typography } from '../components/text.jsx';
import { Show } from '../components/kit.jsx';
import { About, Items, Takeover, ReadIn, merge } from '../components/parts.jsx';
import { Fees } from '../admin/Fees.jsx';
import { api, useLoad } from '../api.js';
import { C } from '../theme.js';

const ICON = { laundry: LaundryIcon, gym: GymIcon };
const EMPTY = { type: '', name: '', about: '', address: '', hours: '', payment: '', extra: {}, items: [], person: '', login: '', password: '', alert: '', alertName: '', alertShare: false };

/** The admin sets up a business for its owner. fees: what a new business pays, to begin with. */
export default function Setup({ onDone, onBack, fees }) {
  const types = useLoad('/types'), [step, setStep] = useState(0), [f, setF] = useState({ ...EMPTY, ...fees }), [err, setErr] = useState(''), [busy, setBusy] = useState(false), phone = useMediaQuery('(max-width:600px)');
  useEffect(() => { scrollTo(0, 0); setErr(''); }, [step]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const steps = ['Kind', 'About', 'Prices', 'Owner', 'Subscription'], last = steps.length - 1;
  const next = async () => {
    if (step === 1 && !f.name.trim()) return setErr('Enter the name of the business.');
    if (step === 2) { const bad = f.items.find((i) => !i.name.trim() || (i.price !== '' && !/^\$?\d+(\.\d{1,2})?$/.test(String(i.price).trim()))); if (bad) return setErr(bad.name.trim() ? `The price of ${bad.name} must be a number, like 12.50.` : 'Every line needs a name. Remove the ones you do not use.'); }
    if (step === 3) { if (!f.person.trim() || !f.login.trim()) return setErr('Enter the name of the owner and how they sign in.'); if (f.password.length < 8) return setErr('The password must be at least 8 characters.'); }
    if (step < last) return setStep(step + 1);
    setBusy(true); setErr('');
    try { await onDone(await api('/admin/shops', { ...f, first: true })); } catch (e) { setErr(e.message); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Box sx={{ maxWidth: 720, mx: 'auto', p: { xs: 2, sm: 4 } }}>
      <Typography variant="h5" fontWeight={800}>New business</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>The owner can change everything but the fees later.</Typography>
      <Stepper activeStep={step} alternativeLabel={phone} sx={{ mb: 3 }}>{steps.map((s) => <Step key={s}><StepLabel>{s}</StepLabel></Step>)}</Stepper>
      <Show q={types}>{(all) => { const type = all[f.type]; return (
        <Paper sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack spacing={2}>
            {step === 0 && <><Typography fontWeight={600}>What kind of business is it?</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>{Object.entries(all).map(([k, t]) => { const Icon = ICON[k] ?? ShopIcon; return (
                <ButtonBase key={k} onClick={() => { setF((x) => ({ ...x, type: k, ...(x.type !== k && { extra: {}, items: t.items.start.map(([name, unit]) => ({ name, unit, price: '' })) }) })); setStep(1); }}
                  sx={{ border: `1.5px solid ${f.type === k ? C.blue : C.line}`, borderRadius: 2.5, p: 2.5, justifyContent: 'flex-start', gap: 2, textAlign: 'left', '&:hover': { borderColor: C.blue } }}>
                  <Icon sx={{ color: C.blue, fontSize: 32 }} /><Typography fontWeight={600}>{t.label}</Typography></ButtonBase>); })}</Box></>}
            {step === 1 && <><ReadIn kind={f.type} onFound={(r) => setF((x) => merge(x, r))} /><About f={f} set={set} type={type} /></>}
            {step === 2 && <><Typography fontWeight={600}>{type.items.label}</Typography><Items items={f.items} onChange={set('items')} type={type} /></>}
            {step === 3 && <><Typography fontWeight={600}>How the owner signs in</Typography>
              <TextField label="Name of the owner" value={f.person} onChange={set('person')} autoComplete="name" /><TextField label="Email or phone number" value={f.login} onChange={set('login')} autoComplete="username" />
              <TextField label="Password" type="text" value={f.password} onChange={set('password')} helperText="At least 8 characters. Give it to the owner." autoComplete="new-password" />
              <Box><Typography fontWeight={600}>Who takes over when a customer wants a person?</Typography><Typography variant="body2" color="text.secondary">The owner, or somebody of their team. It can also be done later.</Typography></Box><Takeover f={f} set={set} /></>}
            {step === 4 && <Fees f={f} set={set} fresh first />}
            {err && <Alert severity="error">{err}</Alert>}
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}><Button data-back onClick={() => (step ? setStep(step - 1) : onBack())}>Back</Button>{step > 0 && <Button variant="contained" onClick={next} disabled={busy}>{step === last ? 'Create the business' : 'Next'}</Button>}</Box>
          </Stack>
        </Paper>); }}</Show>
    </Box>
  );
}
