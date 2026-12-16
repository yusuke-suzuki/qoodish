import { Grade } from '@mui/icons-material';
import {
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Paper,
  Typography
} from '@mui/material';
import type { AppMap } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import Link from '../common/Link.tsx';
import MapAvatar from '../common/MapAvatar.tsx';
import SkeletonTrendingList from './SkeletonTrendingList.tsx';

type Props = {
  maps?: AppMap[];
};

const TrendingMaps = ({ maps }: Props) => {
  const dictionary = useDictionary();
  const localePath = useLocalePath();

  return !maps || maps.length < 1 ? (
    <SkeletonTrendingList />
  ) : (
    <List
      subheader={
        <ListSubheader sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Grade color="secondary" />
          <Typography
            variant="subtitle1"
            sx={{
              color: 'text.primary'
            }}
          >
            {dictionary['trending maps']}
          </Typography>
        </ListSubheader>
      }
      component={Paper}
      variant="outlined"
      sx={{ pt: 2 }}
    >
      {maps.map((map, i) => (
        <ListItemButton
          key={map.id}
          LinkComponent={Link}
          title={map.name}
          href={localePath(`/maps/${map.id}`)}
        >
          <ListItemAvatar>
            <MapAvatar
              src={map.image?.avatar}
              alt={map.name}
              slotProps={{
                img: {
                  loading: 'lazy'
                }
              }}
            />
          </ListItemAvatar>
          <ListItemText
            disableTypography={true}
            primary={
              <Typography variant="subtitle1" noWrap>
                {i + 1}. {map.name}
              </Typography>
            }
            secondary={
              <Typography
                component="p"
                noWrap
                sx={{
                  color: 'text.secondary'
                }}
              >
                {map.description}
              </Typography>
            }
          />
        </ListItemButton>
      ))}
    </List>
  );
};

export default TrendingMaps;
