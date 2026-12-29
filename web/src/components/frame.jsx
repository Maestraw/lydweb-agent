// The menu at the side (behind a button on a phone) and the page beside it.
import { useState } from 'react';
import { Box, List, ListItemButton, ListItemIcon, ListItemText, Button, IconButton, Drawer, Badge, useMediaQuery } from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import { Typography } from './text.jsx';
import { SIDE } from '../theme.js';

/** pages: { key: [label, icon] }. dot: the key of a page with something waiting. */
export function Frame({ sub, user, role, pages, at, go, dot, onOut, children }) {
  const [open, setOpen] = useState(false), phone = useMediaQuery('(max-width:900px)');
  const side = (
    <Box sx={{ width: SIDE.width, bgcolor: SIDE.bg, color: SIDE.text, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ px: 2.5, py: 2.5 }}><Typography fontWeight={800} fontSize={18} color="#fff" lineHeight={1.25}>Lydweb Agent</Typography><Typography fontSize={13} color={SIDE.muted} sx={{ mt: 0.5 }}>{sub}</Typography></Box>
      <List sx={{ px: 1.25, flex: 1, overflowY: 'auto' }}>
        {Object.entries(pages).map(([k, [label, Icon]]) => (
          <ListItemButton key={k} onClick={() => { go(k); setOpen(false); }} selected={k === at} sx={{ borderRadius: 2, mb: 0.25, color: SIDE.text, '&.Mui-selected, &.Mui-selected:hover': { bgcolor: SIDE.active, color: '#fff' }, '&:hover': { bgcolor: SIDE.hover } }}>
            <ListItemIcon sx={{ minWidth: 36, color: 'inherit' }}><Badge color="warning" variant="dot" invisible={k !== dot}><Icon fontSize="small" /></Badge></ListItemIcon>
            <ListItemText primary={label} slotProps={{ primary: { fontSize: 14.5, fontWeight: k === at ? 600 : 400 } }} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ p: 2.5, borderTop: `1px solid ${SIDE.hover}` }}>
        <Typography fontSize={14} color="#fff">{user}</Typography><Typography fontSize={13} color={SIDE.muted}>{role}</Typography>
        <Button size="small" onClick={onOut} sx={{ color: SIDE.text, px: 0, mt: 0.5, justifyContent: 'flex-start' }}>Sign out</Button>
      </Box>
    </Box>
  );
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {phone ? <Drawer open={open} onClose={() => setOpen(false)}>{side}</Drawer> : <Box sx={{ position: 'sticky', top: 0, height: '100vh', flex: 'none' }}>{side}</Box>}
      <Box component="main" sx={{ flex: 1, minWidth: 0, p: { xs: 2, md: 4 }, maxWidth: 1240 }}>
        {phone && <IconButton onClick={() => setOpen(true)} sx={{ mb: 0.5, ml: -1 }} aria-label="Menu"><Badge color="warning" variant="dot" invisible={!dot}><MenuIcon /></Badge></IconButton>}
        {children}
      </Box>
    </Box>
  );
}
