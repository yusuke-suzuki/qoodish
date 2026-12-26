import { TextField } from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';
import {
  type DatetimeLocalRange,
  isWithinRange
} from '../../utils/datetimeLocal.ts';

type Props = {
  value: string;
  range: DatetimeLocalRange;
  onChange: (value: string) => void;
};

export default function CheckinTimeField({
  value,
  range,
  onChange
}: Props) {
  const dictionary = useDictionary();

  return (
    <TextField
      fullWidth
      type="datetime-local"
      label={dictionary['checkin time']}
      value={value}
      error={Boolean(value) && !isWithinRange(value, range)}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: { min: range.min, max: range.max }
      }}
    />
  );
}
