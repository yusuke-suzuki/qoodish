'use client';

import { Box, Button, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import Link from './Link.tsx';

type Props = {
  icon: ReactNode;
  title: string;
  link?: { href: string; label: string };
};

export default function SectionHeading({ icon, title, link }: Props) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
      {icon}
      <Typography variant="subtitle1" sx={{ flex: 1, minWidth: 0 }}>
        {title}
      </Typography>
      {link && (
        <Button
          component={Link}
          href={link.href}
          size="small"
          color="secondary"
        >
          {link.label}
        </Button>
      )}
    </Box>
  );
}
