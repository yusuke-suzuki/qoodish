const MODAL_DIALOG = '.MuiDialog-root [role="dialog"]';

export function otherDialogShown(): boolean {
  return Array.from(document.querySelectorAll(MODAL_DIALOG)).some(
    (dialog) =>
      dialog.getClientRects().length > 0 &&
      getComputedStyle(dialog).visibility !== 'hidden' &&
      !dialog.closest('[aria-hidden="true"]')
  );
}
