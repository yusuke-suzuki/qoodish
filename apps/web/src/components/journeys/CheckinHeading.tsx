import { Box, Typography } from '@mui/material';

type Props = {
  name: string;
  time: string;
};

export default function CheckinHeading({ name, time }: Props) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography
        variant="subtitle1"
        component="h3"
        sx={{
          fontWeight: 700
        }}
      >
        {name}
      </Typography>

      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          display: 'block'
        }}
      >
        {time}
      </Typography>
    </Box>
  );
}
