import { HistoryEdu, Place } from '@mui/icons-material';
import { Avatar, type SxProps, type Theme } from '@mui/material';
import type { SearchResult } from '../../../types/index.ts';
import MapAvatar from '../common/MapAvatar.tsx';

type Props = {
  result: SearchResult;
  alt: string;
  sx?: SxProps<Theme>;
};

const fallbackIconSx = { width: '60%', height: '60%' };

export default function SearchResultAvatar({ result, alt, sx }: Props) {
  if (result.type === 'map') {
    return <MapAvatar alt={alt} src={result.avatar} sx={sx} />;
  }

  return (
    <Avatar alt={alt} src={result.avatar} sx={sx}>
      {result.type === 'chapter' ? (
        <HistoryEdu sx={fallbackIconSx} />
      ) : result.type === 'pin' ? (
        <Place sx={fallbackIconSx} />
      ) : undefined}
    </Avatar>
  );
}
