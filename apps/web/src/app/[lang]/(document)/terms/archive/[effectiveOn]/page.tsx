import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import MarkdownContent from '../../../../../../components/common/MarkdownContent.tsx';
import PreviousTermsNotice from '../../../../../../components/legal/PreviousTermsNotice.tsx';
import { getDictionary } from '../../../../../../utils/getDictionary.ts';
import { getPreviousTerms } from '../../../../../../utils/getLegalDocument.ts';
import { localePath } from '../../../../../../utils/locales.ts';
import {
  buildAlternates,
  defaultOgImage,
  ogImages
} from '../../../../../../utils/metadata.ts';
import { formatEffectiveDate } from '../../../../../../utils/termsRevisions.ts';

type Props = {
  params: Promise<{ lang: string; effectiveOn: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, effectiveOn } = await params;
  const dict = getDictionary(lang);

  if (!getPreviousTerms(lang, effectiveOn)) return {};

  const title = `${dict['terms of service']} (${formatEffectiveDate(lang, effectiveOn)}) | Qoodish`;
  const description = dict['meta description'];
  const path = `/terms/archive/${effectiveOn}`;

  return {
    title,
    description,
    alternates: buildAlternates(lang, path),
    robots: { index: false },
    openGraph: {
      type: 'website',
      title,
      description,
      url: localePath(lang, path),
      images: ogImages(defaultOgImage(lang), dict['meta headline']),
      locale: lang === 'en' ? 'en_US' : 'ja_JP',
      siteName: dict['meta headline']
    },
    twitter: {
      card: 'summary_large_image'
    }
  };
}

export default async function PreviousTermsPage({ params }: Props) {
  const { lang, effectiveOn } = await params;
  const content = getPreviousTerms(lang, effectiveOn);

  if (!content) notFound();

  return (
    <>
      <PreviousTermsNotice date={formatEffectiveDate(lang, effectiveOn)} />
      <MarkdownContent content={content} />
    </>
  );
}
