export type { ModerationObjection } from '@qoodish/api-contract';

export type ModerationObjectionInput = {
  decision_id: number;
  details: string;
};

const RECORD_NUMBER = /^#?([1-9]\d*)$/;

function recordNumber(value: unknown): number | null {
  const match =
    typeof value === 'string'
      ? RECORD_NUMBER.exec(value.normalize('NFKC').trim())
      : null;
  const number = match ? Number(match[1]) : Number.NaN;

  return Number.isSafeInteger(number) ? number : null;
}

export function parseObjection(
  decisionId: unknown,
  details: unknown
): ModerationObjectionInput | null {
  const number = recordNumber(decisionId);
  const trimmedDetails = typeof details === 'string' ? details.trim() : '';

  if (number === null || !trimmedDetails) {
    return null;
  }

  return { decision_id: number, details: trimmedDetails };
}

export function seenObjection(objectionId: unknown): number | null {
  return recordNumber(objectionId);
}
