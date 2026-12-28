import { type NextRequest, NextResponse } from 'next/server';
import { proxyToApi } from '../../../../../../../lib/apiProxy.ts';

const CHAPTER_ID = /^\d+$/;

type Params = {
  params: Promise<{ chapterId: string }>;
};

export async function GET(request: NextRequest, { params }: Params) {
  const { chapterId } = await params;

  if (!CHAPTER_ID.test(chapterId)) {
    return NextResponse.json({ detail: 'Not found' }, { status: 404 });
  }

  return proxyToApi(request, `/me/chapters/${chapterId}/revisions`, {
    signedIn: true
  });
}
