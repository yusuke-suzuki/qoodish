import { TextField } from '@mui/material';
import {
  type DatetimeLocalRange,
  isWithinRange
} from '../../utils/datetimeLocal.ts';

type Props = {
  label: string;
  value: string;
  range: DatetimeLocalRange;
  disabled: boolean;
  onChange: (value: string) => void;
};

export default function DateTimeField({
  label,
  value,
  range,
  disabled,
  onChange
}: Props) {
  return (
    <TextField
      fullWidth
      type="datetime-local"
      label={label}
      value={value}
      disabled={disabled}
      error={Boolean(value) && !isWithinRange(value, range)}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: { min: range.min, max: range.max }
      }}
    />
  );
}
