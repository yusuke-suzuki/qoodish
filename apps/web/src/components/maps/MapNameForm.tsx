import { TextField } from '@mui/material';
import { type ChangeEvent, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';

const MAX_LENGTH = 30;

type Props = {
  value: string;
  onChange: (name: string) => void;
};

export default function MapNameForm({ value, onChange }: Props) {
  const dictionary = useDictionary();

  const [touched, setTouched] = useState(false);

  const error = !touched
    ? undefined
    : !value
      ? dictionary['map name is required']
      : value.length > MAX_LENGTH
        ? dictionary['max characters 30']
        : undefined;

  const handleNameChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setTouched(true);
    onChange(e.target.value);
  };

  return (
    <TextField
      label={dictionary['map name']}
      onChange={handleNameChange}
      error={!!error}
      helperText={error}
      fullWidth
      value={value}
      margin="normal"
      variant="outlined"
    />
  );
}
