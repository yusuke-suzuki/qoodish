import { Stack } from '@mui/material';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import JsonLd from '../../../../../../components/common/JsonLd.tsx';
import LeaveOnBlock from '../../../../../../components/common/LeaveOnBlock.tsx';
import ContainedShell from '../../../../../../components/layouts/ContainedShell.tsx';
import PinDetailPage from '../../../../../../components/pins/PinDetailPage.tsx';
import PinGridSkeleton from '../../../../../../components/pins/PinGridSkeleton.tsx';
import RecommendedPins from '../../../../../../components/pins/RecommendedPins.tsx';
import { getServerAuthState } from '../../../../../../lib/auth.ts';
import { getMap, getMapPinProperties } from '../../../../../../lib/maps.ts';
import { getPin } from '../../../../../../lib/pins.ts';
import { getDictionary } from '../../../../../../utils/getDictionary.ts';
import { localePath } from '../../../../../../utils/locales.ts';
import {
  buildAlternates,
  defaultOgImage,
  ogImages,
  pageRobots
} from '../../../../../../utils/metadata.ts';
import { pinDescription } from '../../../../../../utils/pinDescription.ts';
import { pinPhotos } from '../../../../../../utils/pinPhotos.ts';
import { pinTitle } from '../../../../../../utils/pinTitle.ts';
import { pinStructuredData } from '../../../../../../utils/structuredData.ts';

type Props = {
  params: Promise<{ lang: string; mapId: string; pinId: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, mapId, pinId } = await params;
  const dict = getDictionary(lang);
  const { token } = await getServerAuthState();
  const found = await getPin(pinId, lang, token);
  const pin = found && String(found.map.id) === mapId ? found : null;

  const title = pin ? pinTitle(pin) : 'Qoodish';
  const description = pin
    ? pinDescription(pin, lang)
    : dict['meta description'];
  const keywords = `${
    pin ? `${pin.map.name}, ${pin.name}, ` : ''
  }Qoodish, qoodish, 食べ物, グルメ, 食事, マップ, 地図, 友だち, グループ, 旅行, 観光, 観光スポット, maps, travel, food, group, trip`;
  const thumbnailUrl = (pin && pinPhotos(pin)[0]?.ogp) ?? defaultOgImage(lang);
  const path = `/maps/${mapId}/pins/${pinId}`;

  return {
    title,
    description,
    keywords,
    robots: pageRobots(
      Boolean(pin) && !pin?.map.private && (pin?.notes.length ?? 0) > 0
    ),
    alternates: buildAlternates(lang, path),
    openGraph: {
      type: 'article',
      title,
      description,
      url: localePath(lang, path),
      images: ogImages(thumbnailUrl, pin?.name ?? dict['meta headline']),
      locale: lang === 'en' ? 'en_US' : 'ja_JP',
      siteName: dict['meta headline'],
      publishedTime: pin?.created_at,
      modifiedTime: pin?.updated_at
    },
    twitter: {
      card: 'summary_large_image'
    }
  };
}

export default async function MapPinPage({ params }: Props) {
  const { lang, mapId, pinId } = await params;
  const { token } = await getServerAuthState();
  const pin = await getPin(pinId, lang, token);

  if (!pin || String(pin.map.id) !== mapId) {
    notFound();
  }

  const [map, pinProperties] = await Promise.all([
    getMap(mapId, lang, token),
    getMapPinProperties(mapId, lang, token)
  ]);

  return (
    <>
      <JsonLd data={pinStructuredData(pin, lang)} />

      <ContainedShell>
        <Stack spacing={{ xs: 4, sm: 6 }}>
          <LeaveOnBlock userIds={[map?.author.id]}>
            <PinDetailPage pin={pin} map={map} pinProperties={pinProperties} />
          </LeaveOnBlock>

          <Suspense
            fallback={
              <PinGridSkeleton
                keyPrefix="skeleton-recommended-pins"
                count={4}
              />
            }
          >
            <RecommendedPins pin={pin} lang={lang} token={token} />
          </Suspense>
        </Stack>
      </ContainedShell>
    </>
  );
}
