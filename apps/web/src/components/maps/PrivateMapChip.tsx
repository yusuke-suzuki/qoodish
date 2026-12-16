import { Lock } from '@mui/icons-material';
import { Chip, Typography } from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';

function PrivateMapChip() {
  const dictionary = useDictionary();

  return (
    <Chip
      key="private"
      icon={<Lock fontSize="small" />}
      label={
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary'
          }}
        >
          {dictionary.private}
        </Typography>
      }
      size="small"
    />
  );
}

export default PrivateMapChip;
