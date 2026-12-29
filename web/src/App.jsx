import { Component, useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button } from '@mui/material';
import HomeIcon from '@mui/icons-material/SpaceDashboardOutlined';
import ChatIcon from '@mui/icons-material/ChatOutlined';
import JobsIcon from '@mui/icons-material/AssignmentOutlined';
import PeopleIcon from '@mui/icons-material/PeopleAltOutlined';
import PriceIcon from '@mui/icons-material/SellOutlined';
import AgentIcon from '@mui/icons-material/SupportAgentOutlined';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import RemindIcon from '@mui/icons-material/NotificationsActiveOutlined';
import NoticeIcon from '@mui/icons-material/CampaignOutlined';
import ReportIcon from '@mui/icons-material/BarChartOutlined';
import { Typography } from './components/text.jsx';
import { api, session, visit, server, place, useServer, useLoad } from './api.js';
import { inApp } from './phone.js';
import { Ctx } from './ctx.js';
import { Loading } from './components/kit.jsx';
import { Frame } from './components/frame.jsx';
import SignIn from './pages/SignIn.jsx';
import Home from './pages/Home.jsx';
import Chats from './pages/Chats.jsx';
import Jobs from './pages/Jobs.jsx';
import Customers from './pages/Customers.jsx';
import Prices from './pages/Prices.jsx';
import Agent from './pages/Agent.jsx';
import Settings from './pages/Settings.jsx';
import Reminders from './pages/Reminders.jsx';
import Notices from './pages/Notices.jsx';
import Reports from './pages/Reports.jsx';
import Admin from './admin/Admin.jsx';

/** On a device that uses the test server this is always there, also when nobody can sign in, so there is a way back. */
const Test = () => (inApp && server === 'test' ? <Alert severity="warning" sx={{ borderRadius: 0 }} action={<Button color="inherit" onClick={() => useServer('live')}>Use live</Button>}>Test server {place === 'cloud' ? 'in the cloud' : 'on your computer'}. Nothing here is live.</Alert> : null);
/** A mistake in a page must never leave a white screen. */
class Safe extends Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? <Box sx={{ p: 4, textAlign: 'center' }}><Typography sx={{ mb: 2 }}>Something went wrong on this page. Nothing you saved is lost.</Typography><Button variant="contained" onClick={() => { location.hash = 'home'; location.reload(); }}>Open the start page</Button></Box> : this.props.children; }
}
export default () => <><Test /><Safe><Main /></Safe></>;
function Main() {
  const [me, setMe] = useState(undefined), [failed, setFailed] = useState(null);
  const [hash, setHash] = useState(() => location.hash.slice(1));
  const refresh = useCallback(() => (session.get() ? api('/me').then((m) => { setMe(m); setFailed(null); }).catch((e) => (e.status === 401 ? setMe(null) : setFailed(e))) : Promise.resolve(setMe(null))), []);
  useEffect(() => { refresh(); const f = () => setHash(location.hash.slice(1)), out = () => setMe(null); addEventListener('hashchange', f); addEventListener('signed-out', out); return () => { removeEventListener('hashchange', f); removeEventListener('signed-out', out); }; }, [refresh]);
  const chats = useLoad(me && !me.admin ? '/chats' : null, 8000, () => true);

  if (failed && !me) return <Box sx={{ p: 4, textAlign: 'center' }}><Typography sx={{ mb: 2 }}>{failed.message}</Typography><Button variant="contained" onClick={refresh}>Try again</Button></Box>;
  if (me === undefined) return <Loading />;
  if (!me) return <SignIn onDone={refresh} />;
  const leave = () => { session.set(null); visit.set(null); location.hash = ''; setMe(null); };
  const enter = async (id) => { await api(`/admin/shops/${id}/open`, {}); visit.set(id); location.hash = 'home'; await refresh(); }, back = () => { const id = visit.get(); visit.set(null); setMe(undefined); location.hash = `shops/${id}`; refresh(); };
  if (me.admin) return <Admin me={me} hash={hash} onOut={leave} enter={enter} />;
  const { user, shop, type } = me, owner = user.role === 'owner', unread = (chats.data ?? []).filter((c) => c.needs).length;
  // key: [label, icon, page]
  const pages = { home: ['Home', HomeIcon, Home], chats: ['Chats', ChatIcon, Chats], jobs: [type.jobs.label[1], JobsIcon, Jobs], customers: [type.customer[1], PeopleIcon, Customers], ...(type.members && { reminders: ['Reminders', RemindIcon, Reminders] }), ...(type.members && owner && { notices: ['Notices', NoticeIcon, Notices], reports: ['Reports', ReportIcon, Reports] }), ...(owner && { prices: [type.items.label, PriceIcon, Prices], agent: ['Agent', AgentIcon, Agent], settings: ['Settings', SettingsIcon, Settings] }) };
  const [first, arg] = hash.split('/'), key = pages[first] ? first : 'home', Page = pages[key][2];
  const go = (k) => { location.hash = k; };
  return (
    <Ctx.Provider value={{ me: user, owner, shop, type, today: me.today, link: me.link, numbers: me.numbers ?? [], reload: refresh, go, chats }}>
      <Frame sub={shop.name} user={user.name} role={user.visiting ? 'In their account' : owner ? 'Owner' : 'Staff'} pages={pages} at={key} go={go} dot={unread ? 'chats' : null} onOut={leave}>{user.visiting && <Alert severity="info" sx={{ mb: 2 }} action={<Button onClick={back}>Back to Lydweb</Button>}>You are in the account of {shop.name}. {server === 'live' && 'What you do here is real, and is written in their history.'}</Alert>}<Page key={key} arg={arg} /></Frame>
    </Ctx.Provider>
  );
}
