import { CONTAINED_SHELL_PADDING_Y_MD } from '../layouts/ContainedShell.tsx';

export const PIN_CARD_HEIGHT = `min(560px, calc(100dvh - var(--chrome-top, 0px) - ${CONTAINED_SHELL_PADDING_Y_MD * 2}px))`;
