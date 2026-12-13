import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { metaDescription } from './metaDescription.ts';

describe('metaDescription', () => {
  it('puts a text written over several lines on one line', () => {
    assert.equal(
      metaDescription('  Good coffee.\n\nQuiet  seats.\t', 'Fallback'),
      'Good coffee. Quiet seats.'
    );
  });

  it('falls back when there is no text', () => {
    assert.equal(metaDescription('', 'Fallback'), 'Fallback');
    assert.equal(metaDescription(' \n ', 'Fallback'), 'Fallback');
    assert.equal(metaDescription(null, 'Fallback'), 'Fallback');
    assert.equal(metaDescription(undefined, 'Fallback'), 'Fallback');
  });

  it('keeps a text of 120 characters whole', () => {
    const text = 'あ'.repeat(120);
    assert.equal(metaDescription(text, 'Fallback'), text);
  });

  it('cuts a longer text to 120 characters ending in an ellipsis', () => {
    assert.equal(
      metaDescription('あ'.repeat(121), 'Fallback'),
      `${'あ'.repeat(119)}…`
    );
  });

  it('never cuts an emoji in half', () => {
    const description = metaDescription(
      `${'a'.repeat(118)}👨‍👩‍👧 rest`,
      'Fallback'
    );
    assert.equal(description, `${'a'.repeat(118)}👨‍👩‍👧…`);
  });
});
