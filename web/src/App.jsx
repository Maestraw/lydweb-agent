import { useCallback, useEffect, useState } from 'react';
import { Box, List, ListItemButton, ListItemIcon, ListItemText, Button, IconButton, Drawer, Badge, useMediaQuery } from '@mui/material';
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
import MenuIcon from '@mui/icons-material/Menu';
import { Typography } from './components/text.jsx';
import { api, session, useLoad } from './api.js';
import { SIDE } from './theme.js';
import { Ctx } from './ctx.js';
import { Loading } from './components/kit.jsx';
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

export default function App() {
  const [me, setMe] = useState(undefined), [failed, setFailed] = useState(null), [open, setOpen] = useState(false);
  const [hash, setHash] = useState(() => location.hash.slice(1)), phone = useMediaQuery('(max-width:900px)');
  const refresh = useCallback(() => (session.get() ? api('/me').then((m) => { setMe(m); setFailed(null); }).catch((e) => (e.status === 401 ? setMe(null) : setFailed(e))) : Promise.resolve(setMe(null))), []);
  useEffect(() => { refresh(); const f = () => setHash(location.hash.slice(1)), out = () => setMe(null); addEventListener('hashchange', f); addEventListener('signed-out', out); return () => { removeEventListener('hashchange', f); removeEventListener('signed-out', out); }; }, [refresh]);
  const chats = useLoad(me ? '/chats' : null, 8000);

  if (failed && !me) return <Box sx={{ p: 4, textAlign: 'center' }}><Typography sx={{ mb: 2 }}>{failed.message}</Typography><Button variant="contained" onClick={refresh}>Try again</Button></Box>;
  if (me === undefined) return <Loading />;
  if (!me) return <SignIn onDone={refresh} />;
  const { user, shop, type } = me, owner = user.role === 'owner', unread = (chats.data ?? []).filter((c) => c.needs).length;
  // key: [label, icon, page]
  const pages = { home: ['Home', HomeIcon, Home], chats: ['Chats', ChatIcon, Chats], jobs: [type.jobs.label[1], JobsIcon, Jobs], customers: [type.customer[1], PeopleIcon, Customers], ...(type.members && { reminders: ['Reminders', RemindIcon, Reminders] }), ...(type.members && owner && { notices: ['Notices', NoticeIcon, Notices], reports: ['Reports', ReportIcon, Reports] }), ...(owner && { prices: [type.items.label, PriceIcon, Prices], agent: ['Agent', AgentIcon, Agent], settings: ['Settings', SettingsIcon, Settings] }) };
  const [first, arg] = hash.split('/'), key = pages[first] ? first : 'home', Page = pages[key][2];
  const go = (k) => { location.hash = k; setOpen(false); };
  const side = (
    <Box sx={{ width: SIDE.width, bgcolor: SIDE.bg, color: SIDE.text, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ px: 2.5, py: 2.5 }}><Typography fontWeight={800} fontSize={18} color="#fff" lineHeight={1.25}>Lydweb Agent</Typography><Typography fontSize={13} color={SIDE.muted} sx={{ mt: 0.5 }}>{shop.name}</Typography></Box>
      <List sx={{ px: 1.25, flex: 1, overflowY: 'auto' }}>
        {Object.entries(pages).map(([k, [label, Icon]]) => (
          <ListItemButton key={k} onClick={() => go(k)} selected={k === key} sx={{ borderRadius: 2, mb: 0.25, color: SIDE.text, '&.Mui-selected, &.Mui-selected:hover': { bgcolor: SIDE.active, color: '#fff' }, '&:hover': { bgcolor: SIDE.hover } }}>
            <ListItemIcon sx={{ minWidth: 36, color: 'inherit' }}><Badge color="warning" variant="dot" invisible={k !== 'chats' || !unread}><Icon fontSize="small" /></Badge></ListItemIcon>
            <ListItemText primary={label} slotProps={{ primary: { fontSize: 14.5, fontWeight: k === key ? 600 : 400 } }} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ p: 2.5, borderTop: `1px solid ${SIDE.hover}` }}>
        <Typography fontSize={14} color="#fff">{user.name}</Typography><Typography fontSize={13} color={SIDE.muted}>{owner ? 'Owner' : 'Staff'}</Typography>
        <Button size="small" onClick={() => { session.set(null); location.hash = ''; setMe(null); }} sx={{ color: SIDE.text, px: 0, mt: 0.5, justifyContent: 'flex-start' }}>Sign out</Button>
      </Box>
    </Box>
  );
  return (
    <Ctx.Provider value={{ me: user, owner, shop, type, today: me.today, link: me.link, numbers: me.numbers ?? [], reload: refresh, go, chats }}>
      <Box sx={{ display: 'flex', minHeight: '100vh' }}>
        {phone ? <Drawer open={open} onClose={() => setOpen(false)}>{side}</Drawer> : <Box sx={{ position: 'sticky', top: 0, height: '100vh', flex: 'none' }}>{side}</Box>}
        <Box component="main" sx={{ flex: 1, minWidth: 0, p: { xs: 2, md: 4 }, maxWidth: 1240 }}>
          {phone && <IconButton onClick={() => setOpen(true)} sx={{ mb: 0.5, ml: -1 }} aria-label="Menu"><Badge color="warning" variant="dot" invisible={!unread}><MenuIcon /></Badge></IconButton>}
          <Page key={key} arg={arg} />
        </Box>
      </Box>
    </Ctx.Provider>
  );
}
