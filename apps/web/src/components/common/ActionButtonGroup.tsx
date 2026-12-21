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
          gridAutoColumns: 'minmax(max-content, 1fr)',
          columnGap: 2,
          maxWidth: '100%',
          overflowX: 'auto'
        },
        ...(Array.isArray(sx) ? sx : [sx])
      ]}
    >
      {children}
    </Box>
  );
}
