import {
  FormControl,
  FormControlLabel,
  FormGroup,
  FormLabel,
  Switch
} from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';

type Props = {
  isPrivate: boolean;
  onChange: (isPrivate: boolean) => void;
};

function MapOptions({ isPrivate, onChange }: Props) {
  const dictionary = useDictionary();

  return (
    <FormControl component="fieldset" color="secondary" margin="normal">
      <FormLabel component="legend">{dictionary.options}</FormLabel>
      <FormGroup>
        <FormControlLabel
          control={
            <Switch
              color="secondary"
              checked={isPrivate}
              onChange={(_event, checked) => onChange(checked)}
            />
          }
          label={dictionary['set this map to private']}
        />
      </FormGroup>
    </FormControl>
  );
}

export default MapOptions;
