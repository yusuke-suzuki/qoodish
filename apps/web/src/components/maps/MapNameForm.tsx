import { TextField } from '@mui/material';
import { type ChangeEvent, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { characterCount } from '../../utils/characterCount.ts';
import { textProblem } from '../../utils/textProblem.ts';
import { MAP_NAME_MAX_LENGTH } from './constants.ts';

type Props = {
  value: string;
  onChange: (name: string) => void;
};

export default function MapNameForm({ value, onChange }: Props) {
  const dictionary = useDictionary();

  const [touched, setTouched] = useState(false);
  const length = characterCount(value);

  const problem = touched ? textProblem(value, MAP_NAME_MAX_LENGTH) : null;
  const error =
    problem === 'blank'
      ? dictionary['map name is required']
      : problem === 'too long'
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
      helperText={error ?? `${length} / ${MAP_NAME_MAX_LENGTH}`}
      fullWidth
      value={value}
      margin="normal"
      variant="outlined"
    />
  );
}
