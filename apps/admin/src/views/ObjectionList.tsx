import type { ModerationObjection } from '@qoodish/api-contract';
import { dictionaryFor, type Locale } from '../i18n/index.ts';
import { formatDateTime } from './format.ts';
import { Layout } from './Layout.tsx';

export type ObjectionFormState = {
  decisionId: string;
  details: string;
  error: string | null;
};

const EMPTY_FORM: ObjectionFormState = {
  decisionId: '',
  details: '',
  error: null
};

type Props = {
  locale: Locale;
  timeZone: string;
  objections: ModerationObjection[];
  form?: ObjectionFormState;
};

function ModerationObjectionSummary({
  objection,
  locale,
  timeZone
}: {
  objection: ModerationObjection;
  locale: Locale;
  timeZone: string;
}) {
  const dict = dictionaryFor(locale);

  return (
    <>
      <span class="report-title">
        {dict.objectionTitle(objection.decision_id)}
      </span>
      <span class="muted">
        {[
          `${dict.types[objection.moderatable_type]} ${objection.moderatable_id}`,
          objection.recorded_by,
          formatDateTime(objection.created_at, locale, timeZone)
        ].join(' · ')}
      </span>
      <span class="prewrap">{objection.details}</span>
    </>
  );
}

export function ObjectionList({
  locale,
  timeZone,
  objections,
  form = EMPTY_FORM
}: Props) {
  const dict = dictionaryFor(locale);

  return (
    <Layout locale={locale} title={dict.pendingObjections} path="/objections">
      <h1>{dict.pendingObjections}</h1>

      <section class="card">
        {objections.length === 0 ? (
          <p class="muted">{dict.noPendingObjections}</p>
        ) : (
          <ul class="report-list">
            {objections.map((objection) => (
              <li key={objection.id}>
                {objection.report_id === null ? (
                  <div>
                    <ModerationObjectionSummary
                      objection={objection}
                      locale={locale}
                      timeZone={timeZone}
                    />
                  </div>
                ) : (
                  <a href={`/${locale}/reports/${objection.report_id}`}>
                    <ModerationObjectionSummary
                      objection={objection}
                      locale={locale}
                      timeZone={timeZone}
                    />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="card">
        <form method="post" action={`/${locale}/objections`}>
          <h2>{dict.recordObjection}</h2>
          <p class="muted">{dict.recordObjectionHelp}</p>
          {form.error && (
            <p class="notice notice-error" role="alert">
              {form.error}
            </p>
          )}

          <label class="stacked" for="decision_id">
            {dict.decisionNumber}
          </label>
          <input
            id="decision_id"
            name="decision_id"
            type="text"
            inputmode="numeric"
            required
            autocomplete="off"
            value={form.decisionId}
          />

          <label class="stacked" for="details">
            {dict.objectionDetails}
          </label>
          <textarea
            id="details"
            name="details"
            rows={4}
            required
            aria-describedby="details-help"
          >
            {form.details}
          </textarea>
          <p id="details-help" class="muted">
            {dict.objectionDetailsHelp}
          </p>

          <button type="submit">{dict.recordObjection}</button>
        </form>
      </section>
    </Layout>
  );
}
