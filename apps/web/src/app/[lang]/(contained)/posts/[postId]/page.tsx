import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import JsonLd from '../../../../../components/common/JsonLd.tsx';
import PostDetail from '../../../../../components/posts/PostDetail.tsx';
import { getServerAuthState } from '../../../../../lib/auth.ts';
import { getPost } from '../../../../../lib/posts.ts';
import { getDictionary } from '../../../../../utils/getDictionary.ts';
import { localePath } from '../../../../../utils/locales.ts';
import {
  buildAlternates,
  defaultOgImage,
  ogImages
} from '../../../../../utils/metadata.ts';
import { postStructuredData } from '../../../../../utils/structuredData.ts';

type Props = {
  params: Promise<{ lang: string; postId: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, postId } = await params;
  const dict = getDictionary(lang);
  const post = await getPost(postId, lang);
  const pin = post?.pin;

  const title = pin ? `${pin.name} - ${pin.map.name} | Qoodish` : 'Qoodish';
  const description = post ? post.body : dict['meta description'];
  const keywords = `${
    pin ? `${pin.map.name}, ${pin.name}, ` : ''
  }Qoodish, qoodish, 食べ物, グルメ, 食事, マップ, 地図, 友だち, グループ, 旅行, 観光, 観光スポット, maps, travel, food, group, trip`;
  const thumbnailUrl =
    post && post.images.length > 0 ? post.images[0].ogp : defaultOgImage(lang);
  const path = `/posts/${postId}`;

  return {
    title,
    description,
    keywords,
    robots: !pin || pin.map.private ? 'noindex' : undefined,
    alternates: buildAlternates(lang, path),
    openGraph: {
      type: 'article',
      title,
      description,
      url: localePath(lang, path),
      images: ogImages(thumbnailUrl, pin?.name ?? dict['meta headline']),
      locale: lang === 'en' ? 'en_US' : 'ja_JP',
      siteName: dict['meta headline'],
      publishedTime: post?.created_at,
      modifiedTime: post?.updated_at
    },
    twitter: {
      card: 'summary_large_image'
    }
  };
}

export default async function PostPage({ params }: Props) {
  const { lang, postId } = await params;
  const { token } = await getServerAuthState();
  const post = await getPost(postId, lang, token);

  if (!post) {
    notFound();
  }

  return (
    <>
      <JsonLd data={postStructuredData(post, lang)} />

      <PostDetail post={post} />
    </>
  );
}
