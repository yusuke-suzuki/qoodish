import { OFFLINE_VIEWER_META } from '../../utils/offline.ts';

export default function OfflineViewer({ uid }: { uid: string | null }) {
  return <meta name={OFFLINE_VIEWER_META} content={uid ?? ''} />;
}
