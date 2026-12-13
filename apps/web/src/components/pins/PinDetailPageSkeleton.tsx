import {
  Box,
  Card,
  CardContent,
  CardHeader,
  Divider,
  Skeleton,
  Stack
} from '@mui/material';

export default function PinDetailPageSkeleton() {
  return (
    <Card sx={{ display: { md: 'flex' } }}>
      <Skeleton
        variant="rectangular"
        sx={{
          flex: { md: '1 1 0' },
          height: {
            xs: 240,
            sm: 320,
            md: 'min(560px, calc(100dvh - var(--chrome-top, 0px)))'
          }
        }}
      />

      <Box sx={{ width: { md: 400 }, flexShrink: 0 }}>
        <CardHeader
          title={<Skeleton variant="text" height={40} width="70%" />}
          subheader={<Skeleton width="40%" />}
          action={<Skeleton variant="circular" width={32} height={32} />}
        />

        <CardContent sx={{ pt: 0 }}>
          <Stack direction="row" spacing={1}>
            <Skeleton variant="rounded" width={72} height={32} />
            <Skeleton variant="rounded" width={72} height={32} />
          </Stack>
          <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
            <Skeleton variant="rounded" width={120} height={36} />
            <Skeleton variant="rounded" width={120} height={36} />
          </Stack>
        </CardContent>

        <Divider />

        <CardHeader
          avatar={<Skeleton variant="circular" width={40} height={40} />}
          title={<Skeleton width="40%" />}
          subheader={<Skeleton width="25%" />}
        />
        <CardContent sx={{ pt: 0 }}>
          <Skeleton variant="text" />
          <Skeleton variant="text" />
          <Skeleton variant="text" width="80%" />
        </CardContent>
      </Box>
    </Card>
  );
}
