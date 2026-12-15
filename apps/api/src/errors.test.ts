import { describe, expect, it } from 'vitest';
import { ApiError } from './errors.ts';

describe('ApiError', () => {
  it('uses the default message of the status unless a detail is given', () => {
    expect(new ApiError('Conflict').body('en')).toEqual({
      title: 'Conflict',
      detail: 'A conflict has occurred for the requested resource.'
    });
    expect(
      new ApiError('UnprocessableContent', 'Map name is duplicated.').body('ja')
    ).toEqual({
      title: 'UnprocessableContent',
      detail: 'Map name is duplicated.'
    });
  });

  it('answers 409 to a refusal for the current state alone and 422 otherwise', () => {
    expect(ApiError.refused(['duplicate_map_name']).status).toBe(409);
    expect(ApiError.refused(['user_name_required']).status).toBe(422);
    expect(
      ApiError.refused(['duplicate_map_name', 'image_not_owned']).status
    ).toBe(422);
  });
});
