import { Box, type SxProps, type Theme } from '@mui/material';
import type { ReactNode } from 'react';

type Props = {
  children: ReactNode;
  sx?: SxProps<Theme>;
};

export default function ActionButtonGroup({ children, sx = [] }: Props) {
  return (
    <Box
      sx={[
        {
          display: 'inline-grid',
          gridAutoFlow: 'column',
          gridAutoColumns: '1fr',
          columnGap: 2
        },
        ...(Array.isArray(sx) ? sx : [sx])
      ]}
    >
      {children}
    </Box>
  );
}
