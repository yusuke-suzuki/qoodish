import ContainedShell from '../../../../../../components/layouts/ContainedShell.tsx';
import PinDetailPageSkeleton from '../../../../../../components/pins/PinDetailPageSkeleton.tsx';

export default function Loading() {
  return (
    <ContainedShell>
      <PinDetailPageSkeleton />
    </ContainedShell>
  );
}
