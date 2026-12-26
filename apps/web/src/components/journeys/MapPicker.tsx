import { Map as MapIcon } from '@mui/icons-material';
import {
  Autocomplete,
  ListItem,
  ListItemAvatar,
  ListItemText,
  TextField
} from '@mui/material';
import type { CountedMap } from '@qoodish/api-contract';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import ClearInputAdornment from '../common/ClearInputAdornment.tsx';
import DiscoverButton from '../common/DiscoverButton.tsx';
import MapAvatar from '../common/MapAvatar.tsx';
import NoContents from '../common/NoContents.tsx';

type Props = {
  /** null while the maps are still loading. */
  maps: CountedMap[] | null;
  selected: CountedMap | null;
  onSelect: (map: CountedMap | null) => void;
};

export default function MapPicker({ maps, selected, onSelect }: Props) {
  const dictionary = useDictionary();
  const [inputValue, setInputValue] = useState(selected?.name ?? '');

  const handleInputChange = (text: string) => {
    setInputValue(text);

    if (text === '') {
      onSelect(null);
    }
  };

  if (maps !== null && maps.length < 1) {
    return (
      <NoContents
        icon={MapIcon}
        message={dictionary['maps will see here']}
        action={<DiscoverButton />}
      />
    );
  }

  // A single field keeps the step's Next button in view however many maps
  // there are, and typing narrows them down.
  return (
    <Autocomplete
      fullWidth
      disableClearable={selected !== null}
      clearOnEscape
      options={maps ?? []}
      loading={maps === null}
      loadingText={dictionary.loading}
      noOptionsText={dictionary['map not found']}
      value={selected}
      onChange={(_, map) => onSelect(map)}
      inputValue={inputValue}
      onInputChange={(_, text) => handleInputChange(text)}
      getOptionKey={(map) => map.id}
      getOptionLabel={(map) => map.name}
      getOptionDisabled={(map) => map.pins_count < 1}
      isOptionEqualToValue={(option, value) => option.id === value.id}
      renderOption={({ key, ...optionProps }, map) => (
        <ListItem key={key} {...optionProps}>
          <ListItemAvatar>
            <MapAvatar
              variant="rounded"
              alt={map.name}
              src={map.image?.avatar}
            />
          </ListItemAvatar>
          <ListItemText
            primary={map.name}
            secondary={
              map.pins_count < 1 ? dictionary['no pins yet'] : map.author.name
            }
            slotProps={{
              primary: { noWrap: true },
              secondary: { noWrap: true }
            }}
          />
        </ListItem>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={dictionary.map}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {inputValue && (
                    <ClearInputAdornment
                      edge="start"
                      tabIndex={-1}
                      onClear={() => handleInputChange('')}
                    />
                  )}
                  {params.slotProps.input.endAdornment}
                </>
              )
            }
          }}
        />
      )}
    />
  );
}
