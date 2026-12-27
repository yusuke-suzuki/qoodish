import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import ChapterContent from '../../../../../../components/chapters/ChapterContent.tsx';
import ChapterReadView from '../../../../../../components/chapters/ChapterReadView.tsx';
import PublicChapterReadView from '../../../../../../components/chapters/PublicChapterReadView.tsx';
import JsonLd from '../../../../../../components/common/JsonLd.tsx';
import LeaveOnBlock from '../../../../../../components/common/LeaveOnBlock.tsx';
import OfflineViewer from '../../../../../../components/common/OfflineViewer.tsx';
import { getServerAuthState } from '../../../../../../lib/auth.ts';
import {
  getChapter,
  getChapterComments,
  getMyChapterDraft,
  getUserChapters
} from '../../../../../../lib/chapters.ts';
import { getMap } from '../../../../../../lib/maps.ts';
import { getUserJournal } from '../../../../../../lib/users.ts';
import { chapterText } from '../../../../../../utils/chapterContent.ts';
import { chapterTitle } from '../../../../../../utils/chapterTitle.ts';
import { getDictionary } from '../../../../../../utils/getDictionary.ts';
import { localePath } from '../../../../../../utils/locales.ts';
import { metaDescription } from '../../../../../../utils/metaDescription.ts';
import {
  buildAlternates,
  defaultOgImage,
  ogImages,
  pageRobots
} from '../../../../../../utils/metadata.ts';
import { chapterStructuredData } from '../../../../../../utils/structuredData.ts';

type Props = {
  params: Promise<{ lang: string; chapterId: string }>;
  searchParams: Promise<{ preview?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, chapterId } = await params;
  const dict = getDictionary(lang);
  const chapter = await getChapter(chapterId, lang);

  const title = chapter ? chapterTitle(dict, chapter) : 'Qoodish';
  const description = metaDescription(
    chapter && chapterText(chapter.content),
    dict['meta description']
  );
  const keywords = `${
    chapter?.title ? `${chapter.title}, ` : ''
  }Qoodish, qoodish, 食べ物, グルメ, 食事, マップ, 地図, 友だち, グループ, 旅行, 観光, 観光スポット, maps, travel, food, group, trip`;
  const thumbnailUrl = chapter?.image?.ogp ?? defaultOgImage(lang);
  const path = `/chapters/${chapterId}`;

  return {
    title,
    description,
    keywords,
    robots: pageRobots(chapter?.status === 'published'),
    alternates: buildAlternates(lang, path),
    openGraph: {
      type: 'article',
      title,
      description,
      url: localePath(lang, path),
      images: ogImages(
        thumbnailUrl,
        chapter?.title || dict['untitled chapter']
      ),
      locale: lang === 'en' ? 'en_US' : 'ja_JP',
      siteName: dict['meta headline'],
      publishedTime: chapter?.created_at,
      modifiedTime: chapter?.updated_at
    },
    twitter: {
      card: 'summary_large_image'
    }
  };
}

export default async function ChapterPage({ params, searchParams }: Props) {
  const { lang, chapterId } = await params;
  const { preview } = await searchParams;
  const { token, uid } = await getServerAuthState();
  const draft =
    token && preview === 'true'
      ? await getMyChapterDraft(chapterId, lang)
      : null;
  const chapter = draft?.chapter ?? (await getChapter(chapterId, lang, token));

  if (!chapter) {
    notFound();
  }

  // Deleting a map nullifies the chapters on it, so the chapter outlives it.
  const [map, authorChapters, authorJournal, comments] = token
    ? await Promise.all([
        chapter.map_id ? getMap(String(chapter.map_id), lang, token) : null,
        getUserChapters(chapter.author.id, lang, token),
        getUserJournal(String(chapter.author.id), lang, token),
        getChapterComments(chapterId, lang, token)
      ])
    : [null, [], null, []];

  return (
    <>
      <JsonLd data={chapterStructuredData(chapter, lang)} />
      <Suspense>
        {token ? (
          <LeaveOnBlock userIds={[chapter.author.id, map?.author.id]}>
            <OfflineViewer uid={uid ?? null} />
            <ChapterReadView
              chapter={chapter}
              body={<ChapterContent content={chapter.content} />}
              map={map}
              authorJournal={authorJournal}
              authorPageCount={authorChapters.length}
              comments={comments}
            />
          </LeaveOnBlock>
        ) : (
          <PublicChapterReadView chapterId={chapterId} lang={lang} />
        )}
      </Suspense>
    </>
  );
}
