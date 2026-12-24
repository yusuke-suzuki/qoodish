'use client';

import {
  CloudDoneOutlined,
  CloudOffOutlined,
  CloudSyncOutlined
} from '@mui/icons-material';
import { Box, Tooltip } from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';

const INDICATORS = {
  saved: { Icon: CloudDoneOutlined, label: 'saved' },
  saving: { Icon: CloudSyncOutlined, label: 'saving' },
  failed: { Icon: CloudOffOutlined, label: 'save failed' }
} as const;

export type SaveStatus = keyof typeof INDICATORS;

type Props = {
  status: SaveStatus;
};

export default function SaveStatusIcon({ status }: Props) {
  const dictionary = useDictionary();
  const { Icon, label } = INDICATORS[status];

  return (
    <Tooltip title={dictionary[label]} enterTouchDelay={0}>
      <Box component="span" role="img" sx={{ display: 'flex' }}>
        <Icon fontSize="small" color="action" />
      </Box>
    </Tooltip>
  );
}
