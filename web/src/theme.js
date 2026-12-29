import { createTheme } from '@mui/material/styles';

export const SIDE = { width: 248, bg: '#0F2542', hover: '#183558', active: '#21456F', text: '#D6E2F0', muted: '#9FB4CC' };
export const C = { blue: '#1E5AA8', green: '#1F7A4D', amber: '#A86A12', red: '#B3261E', muted: '#5B6675', line: '#E3E7EC', bg: '#F5F7FA' };

export const theme = createTheme({
  palette: {
    primary: { main: C.blue, dark: '#164580', light: '#E8F0FA', contrastText: '#fff' },
    success: { main: C.green }, warning: { main: C.amber }, error: { main: C.red },
    background: { default: C.bg, paper: '#fff' },
    text: { primary: '#18212B', secondary: C.muted },
    divider: C.line,
  },
  shape: { borderRadius: 10 },
  typography: { fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', button: { textTransform: 'none', fontWeight: 600 } },
  components: {
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: `1px solid ${C.line}` } } },
    MuiDialog: { styleOverrides: { paper: { border: 0 } } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiTableCell: { styleOverrides: { head: { color: C.muted, fontWeight: 500, fontSize: 13 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 500, minHeight: 44 } } },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
  },
});
