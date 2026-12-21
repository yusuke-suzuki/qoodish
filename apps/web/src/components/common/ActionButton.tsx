import { IconButton, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

type Props = {
  icon: ReactNode;
  label: string;
} & (
  | {
      onClick: () => void;
      externalHref?: never;
      active?: boolean;
      disabled?: boolean;
      loading?: boolean;
    }
  | {
      externalHref: string;
      onClick?: never;
      active?: never;
      disabled?: never;
      loading?: never;
    }
);

export default function ActionButton({
  icon,
  label,
  onClick,
  externalHref,
  active,
  disabled,
  loading
}: Props) {
  return (
    <Stack
      spacing={0.5}
      sx={{
        alignItems: 'center'
      }}
    >
      <IconButton
        disabled={disabled}
        loading={loading}
        onClick={onClick}
        {...(externalHref !== undefined && {
          href: externalHref,
          target: '_blank',
          rel: 'noopener noreferrer'
        })}
        aria-label={label}
        aria-pressed={active}
        sx={(theme) => {
          const { action, secondary } = (theme.vars ?? theme).palette;

          return active
            ? {
                color: secondary.contrastText,
                bgcolor: secondary.main,
                '&:hover': { bgcolor: secondary.dark }
              }
            : {
                color: secondary.main,
                bgcolor: theme.alpha(secondary.main, action.selectedOpacity),
                '&:hover': {
                  bgcolor: theme.alpha(
                    secondary.main,
                    `${action.selectedOpacity} + ${action.hoverOpacity}`
                  )
                },
                '&.Mui-disabled': { bgcolor: action.disabledBackground }
              };
        }}
      >
        {icon}
      </IconButton>
      <Typography
        variant="caption"
        color={disabled ? 'text.disabled' : 'secondary'}
        aria-hidden
      >
        {label}
      </Typography>
    </Stack>
  );
}
