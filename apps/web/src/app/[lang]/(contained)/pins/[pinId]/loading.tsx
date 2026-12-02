import { Box } from '@mui/material';
import PinDetailSkeleton from '../../../../../components/pins/PinDetailSkeleton.tsx';
import PinGridSkeleton from '../../../../../components/pins/PinGridSkeleton.tsx';

export default function Loading() {
  return (
    <>
      <PinDetailSkeleton />

      <Box sx={{ mt: { xs: 4, sm: 6 } }}>
        <PinGridSkeleton keyPrefix="skeleton-recommended-pins" count={4} />
      </Box>
    </>
  );
}
