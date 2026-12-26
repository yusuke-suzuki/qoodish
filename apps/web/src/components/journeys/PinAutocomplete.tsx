import { Check, Place } from '@mui/icons-material';
import {
  Autocomplete,
  Avatar,
  ListItem,
  ListItemAvatar,
  ListItemIcon,
  ListItemText,
  TextField
} from '@mui/material';
import type { Pin } from '@qoodish/api-contract';
import { useState } from 'react';
import useCountLabel from '../../hooks/useCountLabel.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import { pinPhotos } from '../../utils/pinPhotos.ts';
import ClearInputAdornment from '../common/ClearInputAdornment.tsx';

type Props = {
  pins: Pin[];
  value: Pin | null;
  /** Pins other check-ins already use, marked in the options. */
  usedPinIds: Set<number | null>;
  disabled: boolean;
  variant?: 'standard' | 'outlined';
  onSelect: (pin: Pin | null) => void;
};

export default function PinAutocomplete({
  pins,
  value,
  usedPinIds,
  disabled,
  variant = 'standard',
  onSelect
}: Props) {
  const dictionary = useDictionary();
  const countLabel = useCountLabel();

  const [inputValue, setInputValue] = useState(value?.name ?? '');

  const handleInputChange = (text: string) => {
    setInputValue(text);

    if (text === '') {
      onSelect(null);
    }
  };

  return (
    <Autocomplete
      fullWidth
      size={variant === 'standard' ? 'small' : 'medium'}
      disabled={disabled}
      disableClearable={value !== null}
      clearOnEscape
      options={pins}
      noOptionsText={dictionary['pin not found']}
      value={value}
      onChange={(_, pin) => onSelect(pin)}
      inputValue={inputValue}
      onInputChange={(_, text) => handleInputChange(text)}
      getOptionKey={(pin) => pin.id}
      getOptionLabel={(pin) => pin.name}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      renderOption={({ key, ...optionProps }, pin) => (
        <ListItem key={key} {...optionProps}>
          <ListItemAvatar>
            <Avatar
              alt={pin.name}
              variant="rounded"
              src={pinPhotos(pin)[0]?.avatar}
            >
              <Place />
            </Avatar>
          </ListItemAvatar>
          <ListItemText
            primary={pin.name}
            secondary={countLabel('notes count', pin.notes.length)}
            slotProps={{
              primary: { noWrap: true },
              secondary: { noWrap: true }
            }}
          />
          {usedPinIds.has(pin.id) && (
            <ListItemIcon sx={{ minWidth: 'auto' }}>
              <Check color="disabled" fontSize="small" />
            </ListItemIcon>
          )}
        </ListItem>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          variant={variant}
          label={dictionary['select pin']}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {inputValue && !disabled && (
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
