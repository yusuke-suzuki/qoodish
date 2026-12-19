import { describe, expect, it } from 'vitest';
import { ApiError } from './errors.ts';

describe('ApiError', () => {
  it('uses the default message of the status unless a detail is given', () => {
    expect(new ApiError('Conflict').body('en')).toEqual({
      title: 'Conflict',
      status: 409,
      detail: 'A conflict has occurred for the requested resource.'
    });
    expect(
      new ApiError('UnprocessableContent', 'Map name is duplicated.').body('ja')
    ).toEqual({
      title: 'Unprocessable Content',
      status: 422,
      detail: 'Map name is duplicated.'
    });
  });

  it('describes a refusal by the problem type of its first message key', () => {
    expect(ApiError.refused(['user_name_required']).body('ja')).toEqual({
      type: 'tag:qoodish.com,2026:user_name_required',
      title: '名前を入力してください。',
      status: 422,
      detail: '名前を入力してください。'
    });
    expect(
      ApiError.refused(['user_name_required', 'duplicate_map_name']).body('en')
    ).toEqual({
      type: 'tag:qoodish.com,2026:user_name_required',
      title: 'Name is required.',
      status: 422,
      detail: 'Name is required. Map name is duplicated.'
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
