/** Plain-language privacy notice shown before Smart sorting can be turned on (FR-4.1). */
export const SMART_SORTING_NOTICE_TITLE = 'Turn on Smart sorting?';

export const SMART_SORTING_NOTICE_BODY = [
  'To read and sort a screenshot, Second Look sends a small, shrunk copy of it (a JPEG, at most 1024 pixels) to an AI service, one batch at a time.',
  'It is used only to read the text and work out why you saved it (a deal, an event, a place...). It is not stored or logged on the server.',
  'Your original photos never leave your phone, and nothing is sent unless this switch is on. Codes, card numbers and ID numbers in the text are hidden before anything is saved.',
  'You can turn it off any time.',
].join('\n\n');

/** Short status line for the Settings screen. */
export function smartStatusText(status: string | undefined, configured: boolean): string {
  if (!configured) return 'The sorting server is not set up yet, so nothing is sent.';
  switch (status) {
    case 'running':
      return 'Sorting your screenshots…';
    case 'done':
      return 'Up to date.';
    case 'rate-limited':
      return 'The AI service is busy. Sorting will try again next time.';
    case 'offline-or-error':
      return 'Could not reach the sorting server. Rules-only for now; it will retry.';
    default:
      return 'Ready.';
  }
}
