import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import JsonLd from '../../../../../components/common/JsonLd.tsx';
import LeaveOnBlock from '../../../../../components/common/LeaveOnBlock.tsx';
import NoteDetail from '../../../../../components/notes/NoteDetail.tsx';
import { getServerAuthState } from '../../../../../lib/auth.ts';
import { getMap } from '../../../../../lib/maps.ts';
import { getNote } from '../../../../../lib/notes.ts';
import { getDictionary } from '../../../../../utils/getDictionary.ts';
import { localePath } from '../../../../../utils/locales.ts';
import { metaDescription } from '../../../../../utils/metaDescription.ts';
import {
  buildAlternates,
  defaultOgImage,
  ogImages,
  pageRobots
} from '../../../../../utils/metadata.ts';
import { notePageTitle } from '../../../../../utils/noteTitle.ts';
import { noteStructuredData } from '../../../../../utils/structuredData.ts';

type Props = {
  params: Promise<{ lang: string; noteId: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, noteId } = await params;
  const dict = getDictionary(lang);
  const { token } = await getServerAuthState();
  const note = await getNote(noteId, lang, token);
  const pin = note?.pin;

  const title = note ? notePageTitle(dict, note) : 'Qoodish';
  const description = metaDescription(note?.body, dict['meta description']);
  const keywords = `${
    pin ? `${pin.map.name}, ${pin.name}, ` : ''
  }Qoodish, qoodish, 食べ物, グルメ, 食事, マップ, 地図, 友だち, グループ, 旅行, 観光, 観光スポット, maps, travel, food, group, trip`;
  const thumbnailUrl =
    note && note.images.length > 0 ? note.images[0].ogp : defaultOgImage(lang);
  const path = `/notes/${noteId}`;

  return {
    title,
    description,
    keywords,
    robots: pageRobots(Boolean(pin) && !pin?.map.private),
    alternates: buildAlternates(lang, path),
    openGraph: {
      type: 'article',
      title,
      description,
      url: localePath(lang, path),
      images: ogImages(thumbnailUrl, pin?.name ?? dict['meta headline']),
      locale: lang === 'en' ? 'en_US' : 'ja_JP',
      siteName: dict['meta headline'],
      publishedTime: note?.created_at,
      modifiedTime: note?.updated_at
    },
    twitter: {
      card: 'summary_large_image'
    }
  };
}

export default async function NotePage({ params }: Props) {
  const { lang, noteId } = await params;
  const { token } = await getServerAuthState();
  const note = await getNote(noteId, lang, token);

  if (!note) {
    notFound();
  }

  const map = token ? await getMap(String(note.pin.map.id), lang, token) : null;

  return (
    <>
      <JsonLd data={noteStructuredData(note, lang)} />

      <LeaveOnBlock userIds={[note.author.id, map?.author.id]}>
        <NoteDetail note={note} />
      </LeaveOnBlock>
    </>
  );
}
