import { TextField, FormControlLabel, Checkbox } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { Row, DateField } from '../components/kit.jsx';

const tick = (set, k) => (e) => set(k)(e.target.checked);
/** What a business pays. fresh: together with the new business, whose owner is the one who pays unless another number is given. */
export function Fees({ f, set, fresh, first }) {
  return <>
    <Row><TextField label="Setup fee in $" value={f.setup} onChange={set('setup')} slotProps={{ htmlInput: { inputMode: 'decimal' } }} /><TextField label="Monthly fee in $" value={f.monthly} onChange={set('monthly')} slotProps={{ htmlInput: { inputMode: 'decimal' } }} /></Row>
    {!fresh && <TextField label="Who pays" value={f.contact} onChange={set('contact')} />}
    <TextField label="WhatsApp number for invoices" value={fresh ? f.contactPhone : f.phone} onChange={set(fresh ? 'contactPhone' : 'phone')} placeholder="077…" helperText={fresh ? 'Empty: the number the owner signs in with' : undefined} />
    <DateField label={first ? 'Subscription starts' : 'Next monthly invoice'} value={f.next} onChange={set('next')} helperText="An invoice is made by itself on this day of each month" />
    {first && <><FormControlLabel control={<Checkbox checked={f.first ?? true} onChange={tick(set, 'first')} disabled={fresh} />} label="Make the first invoice now" sx={{ display: fresh ? 'none' : undefined }} /><FormControlLabel control={<Checkbox checked={f.send} onChange={tick(set, 'send')} />} label="Send the first invoice on WhatsApp" />
      <Typography variant="body2" color="text.secondary">The first invoice has the setup fee, and the first month when the subscription starts today or earlier.</Typography></>}
  </>;
}
