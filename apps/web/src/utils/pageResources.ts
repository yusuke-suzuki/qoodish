export type Resource = {
  kind: 'maps' | 'pins' | 'users' | 'chapters' | 'notes' | 'journeys';
  id: string;
};

type Route = {
  pattern: RegExp;
  signedInOnly?: boolean;
  resources: (ids: string[]) => Resource[];
};

const ROUTES: Route[] = [
  {
    pattern: /^\/maps\/([^/]+)$/,
    resources: ([mapId]) => [{ kind: 'maps', id: mapId }]
  },
  {
    pattern: /^\/maps\/([^/]+)\/pins\/([^/]+)$/,
    resources: ([mapId, pinId]) => [
      { kind: 'maps', id: mapId },
      { kind: 'pins', id: pinId }
    ]
  },
  {
    pattern: /^\/users\/([^/]+)$/,
    resources: ([userId]) => [{ kind: 'users', id: userId }]
  },
  {
    pattern: /^\/chapters\/([^/]+)$/,
    resources: ([chapterId]) => [{ kind: 'chapters', id: chapterId }]
  },
  {
    pattern: /^\/chapters\/([^/]+)\/edit$/,
    signedInOnly: true,
    resources: ([chapterId]) => [{ kind: 'chapters', id: chapterId }]
  },
  {
    pattern: /^\/notes\/([^/]+)$/,
    resources: ([noteId]) => [{ kind: 'notes', id: noteId }]
  },
  {
    pattern: /^\/journeys\/([^/]+)$/,
    signedInOnly: true,
    resources: ([journeyId]) => [{ kind: 'journeys', id: journeyId }]
  }
];

export function requiredResources(path: string, signedIn: boolean): Resource[] {
  for (const { pattern, signedInOnly, resources } of ROUTES) {
    const match = pattern.exec(path);

    if (match) {
      return signedInOnly && !signedIn ? [] : resources(match.slice(1));
    }
  }

  return [];
}

export function resourceApiPath({ kind, id }: Resource): string {
  return kind === 'journeys' ? `/me/journeys/${id}` : `/${kind}/${id}`;
}

const TERMS_ARCHIVE_PATH = /^\/terms\/archive\/([^/]+)$/;

export function archivedTermsDate(path: string): string | null {
  return TERMS_ARCHIVE_PATH.exec(path)?.[1] ?? null;
}
