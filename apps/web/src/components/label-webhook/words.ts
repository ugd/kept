/** The localized reasons a label webhook delivery failed. */
import { useLingui } from '@lingui/react/macro';

export function useReasonWords() {
  const { t } = useLingui();
  return (reason: string | undefined): string => {
    if (!reason) return t`The receiver didn't take the label.`;
    if (reason === 'timeout') return t`The receiver didn't answer in time.`;
    if (reason === 'network') return t`Kept couldn't reach the receiver.`;
    if (reason === 'private_address')
      return t`That address is on a private network. An instance admin can allow it in Admin → Settings.`;
    if (reason === 'redirect_refused')
      return t`The receiver answered with a redirect, which Kept doesn't follow. Use the address it leads to.`;
    const status = /^http_(\d+)$/.exec(reason)?.[1];
    if (status) return t`The receiver answered ${status} and refused the label.`;
    return t`The receiver didn't take the label.`;
  };
}
