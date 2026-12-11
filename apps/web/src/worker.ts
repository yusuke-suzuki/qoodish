import vinext from 'vinext/server/fetch-handler';
import { visibilityChangeRequest } from './lib/visibilityChanges.ts';

export * from 'vinext/server/fetch-handler';

type Context = Parameters<typeof vinext.fetch>[2];

type QueueMessage = {
  readonly body: unknown;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
};

const RETRY_DELAY_SECONDS = 60;

// vinext runs revalidateTag only while it handles a request, so each change
// is handed to the app as a request that only this isolate can make.
async function expireVisibilityChange(
  message: QueueMessage,
  env: unknown,
  ctx: Context
): Promise<void> {
  const res = await vinext
    .fetch(visibilityChangeRequest(message.body), env, ctx)
    .catch((error: unknown) => {
      console.error('Failed to expire a visibility change', error);
      return undefined;
    });

  if (res?.ok) {
    message.ack();
  } else if (res?.status === 400) {
    console.error('Dropped a malformed visibility change', message.body);
    message.ack();
  } else {
    message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
  }
}

export default {
  fetch(request: Request, env: unknown, ctx: Context) {
    return vinext.fetch(request, env, ctx);
  },
  async queue(
    batch: { readonly messages: readonly QueueMessage[] },
    env: unknown,
    ctx: Context
  ) {
    for (const message of batch.messages) {
      await expireVisibilityChange(message, env, ctx);
    }
  }
};
