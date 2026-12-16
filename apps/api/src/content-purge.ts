import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep
} from 'cloudflare:workers';
import {
  cloudflareImageId,
  deleteCloudflareImage
} from './cloudflare-images.ts';
import { chunks, database } from './db/client.ts';
import type { Env } from './env.ts';
import {
  imageDeletionsCompletion,
  photosOfCheckinsQueueing,
  queuedImageDeletionsQuery,
  queuedImagesDeletion
} from './images.ts';
import {
  type ExpiredRecords,
  expiredRecordIds,
  expiredRecordsPurge,
  purgedCheckinIdsQuery
} from './journeys.ts';

const IMAGES_PER_PURGE = 50;
const IMAGE_DELETION_CONCURRENCY = 6;

export type Purge = ExpiredRecords & { purgedAt: number };

export type QueuedImage = { id: number; url: string };

export async function planPurge(env: Env, purgedAt: number): Promise<Purge> {
  return {
    ...(await expiredRecordIds(database(env.DB), purgedAt)),
    purgedAt
  };
}

export async function purgeRecords(env: Env, purge: Purge): Promise<void> {
  const db = database(env.DB);

  await db.batch([
    photosOfCheckinsQueueing(
      db,
      purgedCheckinIdsQuery(db, purge, purge.purgedAt)
    ),
    ...expiredRecordsPurge(db, purge, purge.purgedAt),
    ...queuedImagesDeletion(db)
  ]);
}

export async function queuedImages(env: Env): Promise<QueuedImage[]> {
  return queuedImageDeletionsQuery(database(env.DB), IMAGES_PER_PURGE);
}

export async function deleteImagesAtCloudflare(
  env: Env,
  queued: readonly QueuedImage[]
): Promise<number[]> {
  const deletedIds: number[] = [];

  for (const group of chunks(queued, IMAGE_DELETION_CONCURRENCY)) {
    const outcomes = await Promise.allSettled(
      group.map(async ({ url }) => {
        const imageId = cloudflareImageId(env, url);

        if (imageId !== undefined) {
          await deleteCloudflareImage(env, imageId);
        }
      })
    );

    outcomes.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') {
        deletedIds.push(group[index]?.id ?? 0);
      } else {
        console.error(outcome.reason);
      }
    });
  }

  return deletedIds;
}

export async function completeImageDeletions(
  env: Env,
  imageDeletionIds: readonly number[]
): Promise<void> {
  if (imageDeletionIds.length > 0) {
    await imageDeletionsCompletion(database(env.DB), imageDeletionIds);
  }
}

export class ContentPurge extends WorkflowEntrypoint<Env> {
  async run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<void> {
    const purge = await step.do('find what can no longer be restored', () =>
      planPurge(this.env, event.timestamp.getTime())
    );

    await step.do('purge it with the photos only it showed', () =>
      purgeRecords(this.env, purge)
    );

    const queued = await step.do('find photos to delete', () =>
      queuedImages(this.env)
    );

    const deletedIds = await step.do('delete them at Cloudflare Images', () =>
      deleteImagesAtCloudflare(this.env, queued)
    );

    await step.do('take the deleted ones off the queue', () =>
      completeImageDeletions(this.env, deletedIds)
    );
  }
}
