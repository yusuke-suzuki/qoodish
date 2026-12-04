import { characterCount } from './characterCount.ts';

export type TextProblem = 'blank' | 'too long' | null;

const BLANK_CHARACTER = /[\s\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu;

export function textProblem(text: string, maxLength: number): TextProblem {
  if (text.replace(BLANK_CHARACTER, '') === '') {
    return 'blank';
  }

  if (characterCount(text) > maxLength) {
    return 'too long';
  }

  return null;
}
