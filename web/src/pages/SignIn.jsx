import { useState } from 'react';
import { Box, Paper, TextField, Button, Stack, Alert } from '@mui/material';
import { Typography } from '../components/text.jsx';
import { Form } from '../components/kit.jsx';
import { api } from '../api.js';
import Setup from './Setup.jsx';

export default function SignIn({ onDone }) {
  const [setup, setSetup] = useState(false);
  if (setup) return <Setup onDone={onDone} onBack={() => setSetup(false)} />;
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 420 }}>
        <Typography variant="h5" fontWeight={800}>Lydweb Agent</Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>Answers your customers on WhatsApp, day and night.</Typography>
        <Form initial={{ login: '', password: '' }} label="Sign in" done="" save={(f) => api('/login', f)} onDone={onDone}
          extra={<Button onClick={() => setSetup(true)}>New business</Button>}>
          {(f, set) => <><TextField label="Email or phone number" value={f.login} onChange={set('login')} autoComplete="username" autoFocus /><TextField label="Password" type="password" value={f.password} onChange={set('password')} autoComplete="current-password" /></>}
        </Form>
      </Paper>
    </Box>
  );
}
