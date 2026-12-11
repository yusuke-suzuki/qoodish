import { expireTagsBeforeResponding } from '../../../lib/revalidate.ts';
import {
  expiredTags,
  isDispatched,
  parseVisibilityChange
} from '../../../lib/visibilityChanges.ts';

export async function POST(request: Request) {
  if (!isDispatched(request)) {
    return new Response(null, { status: 404 });
  }

  const change = parseVisibilityChange(
    await request.json().catch(() => undefined)
  );

  if (!change) {
    return new Response(null, { status: 400 });
  }

  expireTagsBeforeResponding(expiredTags(change));

  return new Response(null, { status: 204 });
}
