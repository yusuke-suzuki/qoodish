import { type NextRequest, NextResponse } from 'next/server';
import { proxyToApi } from '../../../../../../../../lib/apiProxy.ts';

const REVISION_PATH = /^\d+\/revisions\/\d+$/;

type Params = {
  params: Promise<{ chapterId: string; revisionId: string }>;
};

export async function GET(request: NextRequest, { params }: Params) {
  const { chapterId, revisionId } = await params;
  const path = `${chapterId}/revisions/${revisionId}`;

  if (!REVISION_PATH.test(path)) {
    return NextResponse.json({ detail: 'Not found' }, { status: 404 });
  }

  return proxyToApi(request, `/me/chapters/${path}`, { signedIn: true });
}
