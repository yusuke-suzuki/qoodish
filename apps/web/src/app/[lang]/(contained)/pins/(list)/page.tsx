import { permanentRedirect } from 'next/navigation';
import { localePath } from '../../../../../utils/locales.ts';

type Props = {
  params: Promise<{ lang: string }>;
};

export default async function PinsPage({ params }: Props) {
  const { lang } = await params;

  permanentRedirect(localePath(lang, '/notes'));
}
