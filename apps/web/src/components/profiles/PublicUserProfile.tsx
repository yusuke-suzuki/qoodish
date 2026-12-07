import { CHAPTERS_TAG, MAPS_TAG, userTag } from '../../lib/cacheTags.ts';
import { getUserChapters } from '../../lib/chapters.ts';
import { getPublicUserPosts } from '../../lib/posts.ts';
import { cachePublic } from '../../lib/publicCache.ts';
import { getProfile, getUserMaps } from '../../lib/users.ts';
import UserProfile from './UserProfile.tsx';

type Props = {
  userId: string;
  lang: string;
};

export default async function PublicUserProfile({ userId, lang }: Props) {
  'use cache';
  await cachePublic(300, [userTag(userId), MAPS_TAG, CHAPTERS_TAG]);

  const [profile, posts, maps, chapters] = await Promise.all([
    getProfile(userId, lang),
    getPublicUserPosts(userId, lang),
    getUserMaps(userId, lang),
    getUserChapters(userId, lang)
  ]);

  if (!profile) {
    return null;
  }

  return (
    <UserProfile
      profile={profile}
      initialPosts={posts.items}
      postsCursor={posts.nextCursor}
      maps={maps}
      journal={null}
      chapters={chapters}
    />
  );
}
