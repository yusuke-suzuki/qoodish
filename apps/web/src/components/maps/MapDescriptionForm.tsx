import { TextField } from '@mui/material';
import { type ChangeEvent, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { characterCount } from '../../utils/characterCount.ts';
import { textProblem } from '../../utils/textProblem.ts';
import { MAP_DESCRIPTION_MAX_LENGTH } from './constants.ts';

type Props = {
  value: string;
  onChange: (description: string) => void;
};

export default function MapDescriptionForm({ value, onChange }: Props) {
  const dictionary = useDictionary();

  const [touched, setTouched] = useState(false);
  const length = characterCount(value);

  const problem = touched
    ? textProblem(value, MAP_DESCRIPTION_MAX_LENGTH)
    : null;
  const error =
    problem === 'blank'
      ? dictionary['description is required']
      : problem === 'too long'
        ? dictionary['max characters 200']
        : undefined;

  const handleDescriptionChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setTouched(true);
    onChange(e.target.value);
  };

  return (
    <TextField
      label={dictionary.description}
      onChange={handleDescriptionChange}
      error={!!error}
      helperText={error ?? `${length} / ${MAP_DESCRIPTION_MAX_LENGTH}`}
      fullWidth
      value={value}
      multiline
      minRows={3}
      margin="normal"
      variant="outlined"
    />
  );
}
