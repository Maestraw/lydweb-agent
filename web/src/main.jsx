import { createRoot } from 'react-dom/client';
import { ThemeProvider, CssBaseline } from '@mui/material';
import { theme } from './theme.js';
import { ToastProvider } from './components/kit.jsx';
import App from './App.jsx';
import './phone.js';
import { choose } from './api.js';

await choose();

createRoot(document.getElementById('root')).render(<ThemeProvider theme={theme}><CssBaseline /><ToastProvider><App /></ToastProvider></ThemeProvider>);
