import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Suspense } from 'react';
import JsonLd from '../../../../../components/common/JsonLd.tsx';
import LeaveOnBlock from '../../../../../components/common/LeaveOnBlock.tsx';
import MapDetailSkeleton from '../../../../../components/maps/MapDetailSkeleton.tsx';
import MapDetailView from '../../../../../components/maps/MapDetailView.tsx';
import PublicMapDetailView from '../../../../../components/maps/PublicMapDetailView.tsx';
import { getServerAuthState } from '../../../../../lib/auth.ts';
import { getMyJourney, getMyJourneys } from '../../../../../lib/journeys.ts';
import {
  getMap,
  getMapChapters,
  getMapCoauthors,
  getMapPinProperties,
  getMapPins
} from '../../../../../lib/maps.ts';
import { getMyProfile } from '../../../../../lib/users.ts';
import { staleSince } from '../../../../../utils/journeyState.ts';
import { mapStructuredData } from '../../../../../utils/structuredData.ts';

type Props = {
  params: Promise<{ lang: string; mapId: string }>;
  children: ReactNode;
  pin: ReactNode;
};

// The skeleton is a Suspense fallback here rather than a loading.tsx, so that
// it covers this layout's own fetches without also covering the pin page.
export default async function MapLayout({ params, children, pin }: Props) {
  const { lang, mapId } = await params;

  return (
    <Suspense key={mapId} fallback={<MapDetailSkeleton />}>
      <MapLayoutContent lang={lang} mapId={mapId} pin={pin}>
        {children}
      </MapLayoutContent>
    </Suspense>
  );
}

type ContentProps = {
  lang: string;
  mapId: string;
  children: ReactNode;
  pin: ReactNode;
};

async function MapLayoutContent({ lang, mapId, children, pin }: ContentProps) {
  const { token } = await getServerAuthState();

  if (!token) {
    if (!(await getMap(mapId, lang))) {
      notFound();
    }

    return (
      <Suspense>
        <PublicMapDetailView mapId={mapId} lang={lang} />
        {children}
        {pin}
      </Suspense>
    );
  }

  const [map, pins, pinProperties, coauthors, chapters, profile, journeys] =
    await Promise.all([
      getMap(mapId, lang, token),
      getMapPins(mapId, lang, token),
      getMapPinProperties(mapId, lang, token),
      getMapCoauthors(mapId, lang, token),
      getMapChapters(mapId, lang, token),
      getMyProfile(lang, token),
      getMyJourneys(lang, token)
    ]);

  if (!map) {
    notFound();
  }

  const currentSummary = journeys.find(
    (journey) => journey.map_id === map.id && !journey.finished_at
  );
  const currentJourney = currentSummary
    ? await getMyJourney(String(currentSummary.id), lang, token)
    : null;
  // biome-ignore lint/nursery/useReactCompiler: a Server Component renders once per request, so this reads the server's clock once.
  const now = Date.now();

  return (
    <LeaveOnBlock userIds={[map.author.id]}>
      <Suspense>
        <JsonLd data={mapStructuredData(map, pins, lang)} />
        <MapDetailView
          map={map}
          pins={pins}
          pinProperties={pinProperties}
          coauthors={coauthors}
          chapters={chapters}
          currentProfile={profile}
          currentJourney={currentJourney}
          quietSince={currentJourney ? staleSince(currentJourney, now) : null}
        />
        {children}
        {pin}
      </Suspense>
    </LeaveOnBlock>
  );
}
