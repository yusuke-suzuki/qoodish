import { bindings, defineConfig, exports, triggers } from 'cf/config';
import {
  CF_ACCESS_TEAM_DOMAIN,
  DEVELOPMENT,
  type Environment,
  MAIL_FROM,
  MAIL_REPLY_TO,
  PRODUCTION,
  REPORT_NOTIFICATION_EMAIL
} from './environments.ts';

const ACCOUNT_ID = '9671c836ad132f87d892b12ccd1809e0';
const IMAGES_ACCOUNT_HASH = 'ij3ygWRDWuATHKgheHKS5A';
const CONTENT_PURGE_SCHEDULE = '17 * * * *';

function defineApiWorker(
  name: string,
  environment: Environment,
  {
    scheduled,
    authEmulatorHost
  }: { scheduled: boolean; authEmulatorHost?: string }
) {
  const accountDeletion = `${name}-account-deletion`;

  return {
    name,
    entrypoint: 'src/index.ts',
    compatibilityDate: '2026-07-01',
    compatibilityFlags: ['nodejs_compat'],
    placement: { mode: 'smart' as const },
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
      traces: { enabled: true },
      logs: { enabled: true },
      issues: { enabled: true }
    },
    env: {
      APP_ENV: bindings.text(environment.appEnv),
      WEB_ENDPOINT: bindings.text(environment.webEndpoint),
      ADMIN_ENDPOINT: bindings.text(environment.adminEndpoint),
      GOOGLE_PROJECT_ID: bindings.text(environment.googleProjectId),
      FIREBASE_AUTH_EMULATOR_HOST: authEmulatorHost
        ? bindings.text(authEmulatorHost)
        : undefined,
      GOOGLE_CLIENT_EMAIL: bindings.text(environment.googleClientEmail),
      CF_ACCESS_TEAM_DOMAIN: bindings.text(CF_ACCESS_TEAM_DOMAIN),
      CF_ACCESS_AUD: bindings.text(environment.accessAud),
      MAIL_FROM: bindings.text(MAIL_FROM),
      MAIL_REPLY_TO: bindings.text(MAIL_REPLY_TO),
      REPORT_NOTIFICATION_EMAIL: bindings.text(REPORT_NOTIFICATION_EMAIL),
      ENCRYPTION_PRIMARY_KEY: bindings.secret(),
      ENCRYPTION_KEY_DERIVATION_SALT: bindings.secret(),
      GOOGLE_PRIVATE_KEY: bindings.secret(),
      CLOUDFLARE_ACCOUNT_ID: bindings.text(ACCOUNT_ID),
      CLOUDFLARE_IMAGES_ACCOUNT_HASH: bindings.text(IMAGES_ACCOUNT_HASH),
      CLOUDFLARE_IMAGES_API_TOKEN: bindings.secret(),
      DB: bindings.d1({
        name: environment.databaseName,
        id: environment.databaseId
      }),
      WEB_PUSH_QUEUE: bindings.queue({ name: environment.webPushQueue }),
      MAIL_QUEUE: bindings.queue({ name: environment.mailQueue }),
      EMAIL: bindings.sendEmail({ allowedSenderAddresses: [MAIL_FROM] }),
      ACCOUNT_DELETION: bindings.workflow({
        name: accountDeletion,
        worker: name,
        exportName: 'AccountDeletion'
      })
    },
    exports: {
      AccountDeletion: exports.workflow({ name: accountDeletion }),
      ContentPurge: exports.workflow({
        name: `${name}-content-purge`,
        schedules: scheduled ? CONTENT_PURGE_SCHEDULE : undefined
      })
    }
  };
}

function queueConsumers(environment: Environment) {
  return [
    triggers.queue({ name: environment.webPushQueue }),
    triggers.queue({ name: environment.mailQueue })
  ];
}

// The end-to-end tests sign in at a local Firebase Auth emulator, whose ID
// tokens this mode trusts unsigned. Its name is no deployed worker's, so a
// mistaken deploy of it replaces nothing that serves users.
const E2E_API_WORKER = 'e2e-qoodish-api';

function defineAuthEmulatorWorker() {
  const { FIREBASE_AUTH_EMULATOR_HOST, GCLOUD_PROJECT } = process.env;

  if (!FIREBASE_AUTH_EMULATOR_HOST || !GCLOUD_PROJECT) {
    throw new Error(
      'The e2e mode needs FIREBASE_AUTH_EMULATOR_HOST and GCLOUD_PROJECT'
    );
  }

  return defineApiWorker(
    E2E_API_WORKER,
    { ...DEVELOPMENT, googleProjectId: GCLOUD_PROJECT },
    { scheduled: false, authEmulatorHost: FIREBASE_AUTH_EMULATOR_HOST }
  );
}

function selectWorker(mode: string | undefined, isPreview: boolean) {
  if (isPreview) {
    return defineApiWorker('dev-qoodish-api', DEVELOPMENT, {
      scheduled: false
    });
  }

  if (mode === 'e2e') {
    return {
      ...defineAuthEmulatorWorker(),
      triggers: queueConsumers(DEVELOPMENT)
    };
  }

  if (mode === 'production') {
    return {
      ...defineApiWorker('prod-qoodish-api', PRODUCTION, { scheduled: true }),
      triggers: queueConsumers(PRODUCTION)
    };
  }

  return {
    ...defineApiWorker('dev-qoodish-api', DEVELOPMENT, { scheduled: true }),
    triggers: queueConsumers(DEVELOPMENT)
  };
}

export default defineConfig(({ mode, isPreview }) => ({
  accountId: ACCOUNT_ID,
  worker: selectWorker(mode, isPreview)
}));
