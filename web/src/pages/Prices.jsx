import { Paper } from '@mui/material';
import { PageHeader, Form } from '../components/kit.jsx';
import { Items } from '../components/parts.jsx';
import { api } from '../api.js';
import { useApp } from '../ctx.js';
export default function Prices() {
  const { shop, type, reload } = useApp();
  return <><PageHeader title={type.items.label} sub="The agent gives these prices to customers, and no others" /><Paper sx={{ p: { xs: 2, sm: 3 }, maxWidth: 820 }}><Form initial={{ items: shop.items }} save={(f) => api('/shop', f, 'PUT')} onDone={reload}>{(f, set) => <Items items={f.items} onChange={set('items')} type={type} />}</Form></Paper></>;
}
