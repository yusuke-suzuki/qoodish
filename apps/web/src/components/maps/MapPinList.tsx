import { Place } from '@mui/icons-material';
import {
  Avatar,
  AvatarGroup,
  Box,
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText
} from '@mui/material';
import type { MouseEvent } from 'react';
import type { Pin } from '../../../types/index.ts';
import useCountLabel from '../../hooks/useCountLabel.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { noteWriters } from '../../utils/noteWriters.ts';
import { pinPhotos } from '../../utils/pinPhotos.ts';
import Link from '../common/Link.tsx';
import NoContents from '../common/NoContents.tsx';

const MAX_WRITERS = 3;

function opensInPlace(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
const WRITER_SIZE = 24;

type Props = {
  pins: Pin[];
  editable: boolean;
  onPinClick: (pin: Pin) => void;
};

function MapPinList({ pins, editable, onPinClick }: Props) {
  const dictionary = useDictionary();
  const countLabel = useCountLabel();
  const localePath = useLocalePath();

  const handleClick = (event: MouseEvent, pin: Pin) => {
    if (!opensInPlace(event)) {
      return;
    }

    event.preventDefault();
    onPinClick(pin);
  };

  // The rows carry their own padding, so the panel around this list has none
  // to give the empty state.
  if (pins.length < 1) {
    return (
      <Box sx={{ py: 4 }}>
        <NoContents
          icon={Place}
          message={
            editable
              ? dictionary['pins will see here']
              : dictionary['no pins yet']
          }
        />
      </Box>
    );
  }

  return (
    <List disablePadding>
      {pins.map((pin) => {
        const [photo] = pinPhotos(pin);

        return (
          <ListItemButton
            key={pin.id}
            divider
            href={localePath(`/maps/${pin.map.id}/pins/${pin.id}`)}
            LinkComponent={Link}
            onClick={(event) => handleClick(event, pin)}
            disableGutters
          >
            <ListItemAvatar>
              <Avatar alt={pin.name} variant="rounded" src={photo?.avatar}>
                <Place />
              </Avatar>
            </ListItemAvatar>
            <ListItemText
              primary={pin.name}
              secondary={countLabel('notes count', pin.notes.length)}
              slotProps={{
                primary: {
                  noWrap: true
                },
                secondary: {
                  noWrap: true
                }
              }}
            />
            <AvatarGroup
              max={MAX_WRITERS}
              sx={{
                flexShrink: 0,
                '& .MuiAvatar-root': {
                  width: WRITER_SIZE,
                  height: WRITER_SIZE,
                  fontSize: 12
                }
              }}
            >
              {noteWriters(pin).map((writer) => (
                <Avatar
                  key={writer.id}
                  src={writer.image?.avatar}
                  alt={writer.name}
                  slotProps={{
                    img: {
                      loading: 'lazy'
                    }
                  }}
                />
              ))}
            </AvatarGroup>
          </ListItemButton>
        );
      })}
    </List>
  );
}

export default MapPinList;
