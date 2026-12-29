// The fields every payment needs: how, in which currency, how much. Prices are in dollars; other money is changed at the rate typed in.
import { TextField, FormControlLabel, Checkbox } from '@mui/material';
import { Row, Choose } from './kit.jsx';
import { METHODS, usd } from '../api.js';

export const CURRENCIES = { USD: ['US dollar ($)', '$'], ZWG: ['ZiG', 'ZiG'], ZAR: ['Rand (R)', 'R'] };
const two = (n) => String(Math.round(n * 100) / 100), num = (v) => Number(String(v).replace(/^\$/, '')) || 0;
/** Fills in the amount from what it is in dollars. */
export const owing = (f, dollars) => ({ ...f, dollars: String(dollars), amount: f.currency === 'USD' ? String(dollars) : num(f.rate) ? two(num(dollars) * num(f.rate)) : '' });
export const cash = (dollars) => ({ dollars: String(dollars), amount: String(dollars), currency: 'USD', rate: '', method: '', ref: '', send: true });
/** What to say after a payment, and whether its PDF went out. */
export const said = (r, words) => (!r.told ? [words] : r.why ? [`${words}, but nothing was sent: ${r.why}.`, 'warning'] : [`${words}. The PDF is being sent on WhatsApp.`]);
/** f: the form with the fields of cash(). rates: the ones used last. */
export function Money({ f, setF, rates = {}, paper = 'Send the receipt as a PDF on WhatsApp' }) {
  const own = f.currency !== 'USD', name = CURRENCIES[f.currency][1], worth = own && num(f.rate) && num(f.amount) ? Math.round((num(f.amount) / num(f.rate)) * 100) : 0, put = (k) => (e) => { const v = e.target.value; setF((x) => ({ ...x, [k]: v })); };
  return <>
    <Row><Choose label="Payment method" required options={METHODS} value={f.method} onChange={put('method')} /><Choose label="Currency" required options={Object.entries(CURRENCIES).map(([k, [l]]) => [k, l])} value={f.currency} onChange={(e) => { const currency = e.target.value; setF((x) => owing({ ...x, currency, rate: currency === 'USD' ? '' : String(rates[currency] ?? '') }, x.dollars)); }} /></Row>
    {own && <TextField label={`How much ${name} makes $1`} required value={f.rate} onChange={(e) => { const rate = e.target.value; setF((x) => owing({ ...x, rate }, x.dollars)); }} slotProps={{ htmlInput: { inputMode: 'decimal' } }} helperText={rates[f.currency] ? 'The rate you used last. Change it when it moved.' : 'The rate of the day. It is kept for the next time.'} />}
    <Row><TextField label={`Amount in ${name}`} required value={f.amount} onChange={(e) => { const amount = e.target.value; setF((x) => ({ ...x, amount, ...(x.currency === 'USD' ? { dollars: amount } : num(x.rate) && { dollars: two(num(amount) / num(x.rate)) }) })); }} slotProps={{ htmlInput: { inputMode: 'decimal' } }} helperText={worth ? `Counts as ${usd(worth)}` : undefined} /><TextField label="Reference" value={f.ref} onChange={put('ref')} /></Row>
    <FormControlLabel control={<Checkbox checked={f.send} onChange={(e) => { const send = e.target.checked; setF((x) => ({ ...x, send })); }} />} label={paper} />
  </>;
}
