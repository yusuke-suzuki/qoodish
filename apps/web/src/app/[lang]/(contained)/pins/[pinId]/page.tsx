import { notFound, permanentRedirect } from 'next/navigation';
import { getServerAuthState } from '../../../../../lib/auth.ts';
import { getPin } from '../../../../../lib/pins.ts';
import { localePath } from '../../../../../utils/locales.ts';

type Props = {
  params: Promise<{ lang: string; pinId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function PinPage({ params, searchParams }: Props) {
  const { lang, pinId } = await params;
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of [value ?? []].flat()) {
      query.append(key, item);
    }
  }

  const { token } = await getServerAuthState();
  const pin = await getPin(pinId, lang, token);

  if (!pin) {
    notFound();
  }

  const path = localePath(lang, `/maps/${pin.map.id}/pins/${pin.id}`);

  permanentRedirect(query.size > 0 ? `${path}?${query}` : path);
}
