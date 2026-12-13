import { Container } from '@mui/material';
import type { ReactNode } from 'react';

export const CONTAINED_SHELL_PADDING_Y_MD = 32;

type Props = {
  children: ReactNode;
};

export default function ContainedShell({ children }: Props) {
  return (
    <Container sx={{ py: { xs: 2, md: `${CONTAINED_SHELL_PADDING_Y_MD}px` } }}>
      {children}
    </Container>
  );
}
