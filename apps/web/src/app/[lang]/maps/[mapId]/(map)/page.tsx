import type { Metadata } from 'next';
import { getServerAuthState } from '../../../../../lib/auth.ts';
import { getMap } from '../../../../../lib/maps.ts';
import { getDictionary } from '../../../../../utils/getDictionary.ts';
import { localePath } from '../../../../../utils/locales.ts';
import { mapTitle } from '../../../../../utils/mapTitle.ts';
import { metaDescription } from '../../../../../utils/metaDescription.ts';
import {
  buildAlternates,
  defaultOgImage,
  ogImages,
  pageRobots
} from '../../../../../utils/metadata.ts';

type Props = {
  params: Promise<{ lang: string; mapId: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, mapId } = await params;
  const dict = getDictionary(lang);
  const { token } = await getServerAuthState();
  const map = await getMap(mapId, lang, token);

  const title = map ? mapTitle(map) : 'Qoodish';
  const description = metaDescription(
    map?.description,
    dict['meta description']
  );
  const keywords = `${
    map ? `${map.name}, ` : ''
  }Qoodish, qoodish, 食べ物, グルメ, 食事, マップ, 地図, 友だち, グループ, 旅行, 観光, 観光スポット, maps, travel, food, group, trip`;
  const thumbnailUrl = map?.image?.ogp ?? defaultOgImage(lang);
  const path = `/maps/${mapId}`;

  return {
    title,
    description,
    keywords,
    robots: pageRobots(Boolean(map) && !map?.private),
    alternates: buildAlternates(lang, path),
    openGraph: {
      type: 'website',
      title,
      description,
      url: localePath(lang, path),
      images: ogImages(thumbnailUrl, map?.name ?? dict['meta headline']),
      locale: lang === 'en' ? 'en_US' : 'ja_JP',
      siteName: dict['meta headline']
    },
    twitter: {
      card: 'summary_large_image'
    }
  };
}

export default function MapPage() {
  return null;
}
