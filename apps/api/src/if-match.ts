import { ApiError } from './errors.ts';

export function assertIfMatch(ifMatch: string | undefined, etag: string): void {
  if (
    ifMatch !== undefined &&
    !ifMatch.split(',').some((tag) => ['*', etag].includes(tag.trim()))
  ) {
    throw new ApiError('PreconditionFailed');
  }
}
