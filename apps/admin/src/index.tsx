import { type Context, Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { ACCESS_JWT_HEADER, hasAccess } from './access.ts';
import {
  type ApiContext,
  ApiUnavailableError,
  decideReport,
  getReport,
  grantRole,
  listPendingObjections,
  listPendingReports,
  listRoles,
  listStaffMembers,
  recordObjection,
  revokeStaffMember,
  unassignRole
} from './api.ts';
import { type Asset, assetViewport, parseAssetFileName } from './assets.ts';
import {
  dictionaryFor,
  isLocale,
  type Locale,
  preferredLocale
} from './i18n/index.ts';
import { parseObjection, seenObjection } from './objections.ts';
import {
  type DecisionInput,
  parseDecision,
  type VisibilityChange,
  visibilityChange
} from './reports.ts';
import { parseGrant } from './staff.ts';
import { STYLES } from './styles.ts';
import { AssetDocument, READY_SELECTOR } from './views/AssetDocument.tsx';
import { AssetList } from './views/AssetList.tsx';
import { Message } from './views/Message.tsx';
import {
  type ObjectionFormState,
  ObjectionList
} from './views/ObjectionList.tsx';
import { type DecisionFormState, ReportDetail } from './views/ReportDetail.tsx';
import { ReportList } from './views/ReportList.tsx';
import { type GrantFormState, StaffList } from './views/StaffList.tsx';

type Env = {
  API: Fetcher;
  VISIBILITY_CHANGES: Queue<VisibilityChange>;
  WEB_ENDPOINT: string;
  TIME_ZONE: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  BROWSER: BrowserRun;
};

type AppEnv = { Bindings: Env; Variables: { assertion: string } };

const RENDER_CACHE_TTL_SECONDS = 86400;

const RENDER_TIMEOUT_MS = 20000;

const app = new Hono<AppEnv>();

app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'https://imagedelivery.net'],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"]
    },
    referrerPolicy: 'no-referrer',
    xFrameOptions: 'DENY'
  })
);

app.use('*', async (c, next) => {
  c.header('X-Robots-Tag', 'noindex, nofollow');
  c.header('Cache-Control', 'no-store');
  await next();
});

app.use('*', async (c, next) => {
  const assertion = c.req.header(ACCESS_JWT_HEADER);
  const allowed = await hasAccess(assertion, {
    teamDomain: c.env.CF_ACCESS_TEAM_DOMAIN,
    audience: c.env.CF_ACCESS_AUD
  });

  if (!allowed || !assertion) {
    return c.text('Unauthorized', 401);
  }

  c.set('assertion', assertion);
  await next();
});

app.use('*', csrf());

function localeOf(c: Context<AppEnv>): Locale {
  const lang = c.req.param('lang');
  return isLocale(lang)
    ? lang
    : preferredLocale(c.req.header('accept-language'));
}

function apiContext(c: Context<AppEnv>, locale: Locale): ApiContext {
  return {
    api: c.env.API,
    assertion: c.get('assertion'),
    locale
  };
}

async function announceVisibilityChange(
  queue: Queue<VisibilityChange>,
  context: ApiContext,
  reportId: string,
  decision: DecisionInput
): Promise<void> {
  try {
    const report = await getReport(context, reportId);

    if (!report.ok) {
      console.error('Failed to read a decided report', reportId, report.status);
      return;
    }

    const change = visibilityChange(report.data, decision.outcome);

    if (change) {
      await queue.send(change);
    }
  } catch (error) {
    console.error('Failed to announce a visibility change', error);
  }
}

function notFound(c: Context<AppEnv>, locale: Locale) {
  return c.html(
    <Message locale={locale} message={dictionaryFor(locale).notFound} />,
    404
  );
}

function forbidden(c: Context<AppEnv>, locale: Locale) {
  return c.html(
    <Message locale={locale} message={dictionaryFor(locale).forbidden} />,
    403
  );
}

function refused(c: Context<AppEnv>, locale: Locale, status: number) {
  return status === 403 ? forbidden(c, locale) : notFound(c, locale);
}

async function renderReport(
  c: Context<AppEnv>,
  locale: Locale,
  reportId: string,
  form?: DecisionFormState,
  status: 200 | 422 = 200
) {
  const result = await getReport(apiContext(c, locale), reportId);

  if (!result.ok) {
    return refused(c, locale, result.status);
  }

  return c.html(
    <ReportDetail
      locale={locale}
      timeZone={c.env.TIME_ZONE}
      webEndpoint={c.env.WEB_ENDPOINT}
      report={result.data}
      form={form}
    />,
    status
  );
}

async function renderObjections(
  c: Context<AppEnv>,
  locale: Locale,
  form?: ObjectionFormState
) {
  const result = await listPendingObjections(apiContext(c, locale));

  if (!result.ok) {
    return refused(c, locale, result.status);
  }

  return c.html(
    <ObjectionList
      locale={locale}
      timeZone={c.env.TIME_ZONE}
      objections={result.data}
      form={form}
    />,
    form?.error ? 422 : 200
  );
}

async function renderStaff(
  c: Context<AppEnv>,
  locale: Locale,
  { error = null, form }: { error?: string | null; form?: GrantFormState } = {}
) {
  const context = apiContext(c, locale);
  const [staffMembers, roles] = await Promise.all([
    listStaffMembers(context),
    listRoles(context)
  ]);

  if (!staffMembers.ok) {
    return refused(c, locale, staffMembers.status);
  }

  if (!roles.ok) {
    return refused(c, locale, roles.status);
  }

  return c.html(
    <StaffList
      locale={locale}
      staffMembers={staffMembers.data}
      roles={roles.data}
      updatedEmail={error ? null : (c.req.query('updated') ?? null)}
      error={error}
      form={form}
    />,
    error ? 422 : 200
  );
}

async function afterStaffChange(
  c: Context<AppEnv>,
  locale: Locale,
  result: Awaited<ReturnType<typeof revokeStaffMember>>
) {
  if (!result.ok && result.status === 403) {
    return forbidden(c, locale);
  }

  if (!result.ok) {
    return renderStaff(c, locale, {
      error: result.detail ?? dictionaryFor(locale).notFound
    });
  }

  return c.redirect(
    `/${locale}/staff?updated=${encodeURIComponent(result.data.email)}`,
    303
  );
}

async function renderAsset(
  browser: BrowserRun,
  asset: Asset
): Promise<ArrayBuffer | null> {
  const html = await (<AssetDocument asset={asset} />).toString();

  try {
    const rendered = await browser.quickAction('screenshot', {
      html,
      viewport: assetViewport(asset),
      gotoOptions: { waitUntil: 'networkidle0' },
      waitForSelector: {
        selector: READY_SELECTOR,
        timeout: RENDER_TIMEOUT_MS
      },
      screenshotOptions: { type: 'png', omitBackground: true },
      cacheTTL: RENDER_CACHE_TTL_SECONDS
    });

    if (!rendered.ok) {
      console.error(
        `Asset render failed [${rendered.status}]: ${await rendered.text()}`
      );
      return null;
    }

    return await rendered.arrayBuffer();
  } catch (error) {
    console.error(`Asset render failed: ${error}`);
    return null;
  }
}

app.get('/styles.css', (c) => {
  c.header('Content-Type', 'text/css; charset=utf-8');
  return c.body(STYLES);
});

app.get('/assets/:file', async (c) => {
  const locale = localeOf(c);
  const asset = parseAssetFileName(c.req.param('file'));

  if (!asset) {
    return notFound(c, locale);
  }

  const png = await renderAsset(c.env.BROWSER, asset);

  if (!png) {
    return c.html(
      <Message locale={locale} message={dictionaryFor(locale).renderFailed} />,
      502
    );
  }

  return c.body(png, 200, { 'Content-Type': 'image/png' });
});

app.get('/', (c) =>
  c.redirect(`/${preferredLocale(c.req.header('accept-language'))}/reports`)
);

app.use('/:lang/*', async (c, next) => {
  if (!isLocale(c.req.param('lang'))) {
    return notFound(c, localeOf(c));
  }

  await next();
});

app.get('/:lang', (c) =>
  isLocale(c.req.param('lang'))
    ? c.redirect(`/${c.req.param('lang')}/reports`)
    : notFound(c, localeOf(c))
);

app.get('/:lang/reports', async (c) => {
  const locale = localeOf(c);
  const result = await listPendingReports(apiContext(c, locale));

  if (!result.ok) {
    return refused(c, locale, result.status);
  }

  const decided = Number.parseInt(c.req.query('decided') ?? '', 10);

  return c.html(
    <ReportList
      locale={locale}
      timeZone={c.env.TIME_ZONE}
      reports={result.data}
      decidedId={Number.isSafeInteger(decided) ? decided : null}
    />
  );
});

app.get('/:lang/reports/:id{[0-9]+}', (c) =>
  renderReport(c, localeOf(c), c.req.param('id'))
);

app.post('/:lang/reports/:id{[0-9]+}/decision', async (c) => {
  const locale = localeOf(c);
  const reportId = c.req.param('id');
  const body = await c.req.parseBody();
  const decision = parseDecision(body.outcome, body.reason);
  const reason = typeof body.reason === 'string' ? body.reason : '';

  if (!decision) {
    return renderReport(
      c,
      locale,
      reportId,
      {
        outcome: null,
        reason,
        error: dictionaryFor(locale).invalidDecision,
        objectionId: seenObjection(body.objection_id)
      },
      422
    );
  }

  const result = await decideReport(apiContext(c, locale), reportId, {
    ...decision,
    objection_id: seenObjection(body.objection_id)
  });

  if (!result.ok && result.status === 403) {
    return forbidden(c, locale);
  }

  if (!result.ok) {
    return renderReport(
      c,
      locale,
      reportId,
      {
        outcome: decision.outcome,
        reason,
        error: result.detail ?? dictionaryFor(locale).invalidDecision
      },
      422
    );
  }

  c.executionCtx.waitUntil(
    announceVisibilityChange(
      c.env.VISIBILITY_CHANGES,
      apiContext(c, locale),
      reportId,
      decision
    )
  );

  return c.redirect(`/${locale}/reports?decided=${reportId}`, 303);
});

app.get('/:lang/objections', (c) => renderObjections(c, localeOf(c)));

app.post('/:lang/objections', async (c) => {
  const locale = localeOf(c);
  const dict = dictionaryFor(locale);
  const body = await c.req.parseBody();
  const form = {
    decisionId: typeof body.decision_id === 'string' ? body.decision_id : '',
    details: typeof body.details === 'string' ? body.details : ''
  };
  const objection = parseObjection(body.decision_id, body.details);

  if (!objection) {
    return renderObjections(c, locale, {
      ...form,
      error: dict.invalidObjection
    });
  }

  const result = await recordObjection(apiContext(c, locale), objection);

  if (!result.ok && result.status === 403) {
    return forbidden(c, locale);
  }

  if (!result.ok) {
    return renderObjections(c, locale, {
      ...form,
      error:
        result.status === 404
          ? dict.decisionNotFound
          : (result.detail ?? dict.invalidObjection)
    });
  }

  return c.redirect(
    result.data.report_id === null
      ? `/${locale}/objections`
      : `/${locale}/reports/${result.data.report_id}`,
    303
  );
});

app.get('/:lang/staff', (c) => renderStaff(c, localeOf(c)));

app.get('/:lang/assets', (c) => c.html(<AssetList locale={localeOf(c)} />));

app.post('/:lang/staff', async (c) => {
  const locale = localeOf(c);
  const body = await c.req.parseBody();
  const form = {
    email: typeof body.email === 'string' ? body.email : '',
    roleId: typeof body.role_id === 'string' ? body.role_id : ''
  };
  const grant = parseGrant(body.email, body.role_id);

  if (!grant) {
    return renderStaff(c, locale, {
      error: dictionaryFor(locale).invalidGrant,
      form
    });
  }

  const result = await grantRole(apiContext(c, locale), grant);

  if (!result.ok && result.status !== 403) {
    return renderStaff(c, locale, {
      error: result.detail ?? dictionaryFor(locale).invalidGrant,
      form
    });
  }

  return afterStaffChange(c, locale, result);
});

app.post(
  '/:lang/staff/:id{[0-9]+}/roles/:roleId{[0-9]+}/removal',
  async (c) => {
    const locale = localeOf(c);
    const result = await unassignRole(
      apiContext(c, locale),
      c.req.param('id'),
      c.req.param('roleId')
    );

    return afterStaffChange(c, locale, result);
  }
);

app.post('/:lang/staff/:id{[0-9]+}/revocation', async (c) => {
  const locale = localeOf(c);
  const result = await revokeStaffMember(
    apiContext(c, locale),
    c.req.param('id')
  );

  return afterStaffChange(c, locale, result);
});

app.notFound((c) => notFound(c, localeOf(c)));

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return error.getResponse();
  }

  if (error instanceof ApiUnavailableError) {
    console.error(error.message);
    const locale = localeOf(c);

    return c.html(
      <Message
        locale={locale}
        message={dictionaryFor(locale).apiUnavailable}
      />,
      502
    );
  }

  throw error;
});

export default app;
