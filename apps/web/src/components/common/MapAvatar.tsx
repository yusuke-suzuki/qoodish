import { Map as MapIcon } from '@mui/icons-material';
import { Avatar, type AvatarProps } from '@mui/material';

type Props = Omit<AvatarProps, 'children'>;

export default function MapAvatar(props: Props) {
  return (
    <Avatar {...props}>
      <MapIcon sx={{ width: '60%', height: '60%' }} />
    </Avatar>
  );
}
