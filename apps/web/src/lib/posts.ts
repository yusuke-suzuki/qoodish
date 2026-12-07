import type { CursorPage, PostWithPin } from '../../types/index.ts';
import { apiFetchPage } from './api.ts';

export function getTimelinePosts(
  cursor?: string
): Promise<CursorPage<PostWithPin>> {
  return apiFetchPage<PostWithPin>('/posts', { cursor });
}
