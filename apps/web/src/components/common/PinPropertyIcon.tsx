import { Sell } from '@mui/icons-material';
import { Box } from '@mui/material';

type Props = {
  icon: string | null;
  className?: string;
};

export default function PinPropertyIcon({ icon, className }: Props) {
  return (
    <Box
      component="span"
      aria-hidden
      className={className}
      sx={{ display: 'inline-flex', fontSize: 18, lineHeight: 1 }}
    >
      {icon ?? <Sell fontSize="inherit" />}
    </Box>
  );
}
