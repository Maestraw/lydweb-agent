// Typography that still takes fontWeight, color and so on directly: Material UI 9 only reads them from sx.
import { Typography as Base } from '@mui/material';
export function Typography({ fontWeight, fontSize, color, textAlign, lineHeight, sx, ...p }) {
  const own = Object.fromEntries(Object.entries({ fontWeight, fontSize, color, textAlign, lineHeight }).filter(([, v]) => v !== undefined));
  return <Base sx={{ ...own, ...sx }} {...p} />;
}
