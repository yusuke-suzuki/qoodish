import { createWorkersResponseStoreSelfContainedConfig } from '@vinext/cloudflare/cache/config';
import { bindings, defineConfig, exports, triggers } from 'cf/config';

const ACCOUNT_ID = '9671c836ad132f87d892b12ccd1809e0';

type Environment = {
  appEnv: string;
  apiWorker: string;
  visibilityChangesQueue: string;
  maintenanceNamespaceId: string;
  analyticsDataset: string;
  imageUploadBurstNamespace: string;
  imageUploadNamespace: string;
};

const PRODUCTION: Environment = {
  appEnv: 'production',
  apiWorker: 'prod-qoodish-api',
  visibilityChangesQueue: 'prod-qoodish-visibility-changes',
  maintenanceNamespaceId: '6c78b3e0223e45889bce5d43c6a96844',
  analyticsDataset: 'prod_qoodish_web_events',
  imageUploadBurstNamespace: '1001',
  imageUploadNamespace: '1002'
};

const DEVELOPMENT: Environment = {
  appEnv: 'development',
  apiWorker: 'dev-qoodish-api',
  visibilityChangesQueue: 'dev-qoodish-visibility-changes',
  maintenanceNamespaceId: '8a56a701dfff4c26842908926149f651',
  analyticsDataset: 'dev_qoodish_web_events',
  imageUploadBurstNamespace: '2001',
  imageUploadNamespace: '2002'
};

const PREVIEW: Environment = {
  ...DEVELOPMENT,
  imageUploadBurstNamespace: '3001',
  imageUploadNamespace: '3002'
};

async function defineWebWorker(name: string, environment: Environment) {
  const responseStore = await createWorkersResponseStoreSelfContainedConfig({
    worker: name,
    bucket: `${name}-response-store`
  });

  return {
    ...responseStore,
    name,
    entrypoint: 'src/worker.ts',
    compatibilityDate: '2026-11-10',
    compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
    observability: {
      enabled: true,
      traces: { enabled: true },
      logs: { enabled: true },
      issues: { enabled: true }
    },
    assets: {
      htmlHandling: 'none' as const,
      notFoundHandling: 'none' as const,
      runWorkerFirst: [
        '/*',
        '!/_next/static/*',
        '!/*/_next/static/*',
        '!/icons/*',
        '!/og/*',
        '!/screenshots/*',
        // vinext lists the public files while bundling, before sw.js exists.
        '!/sw.js'
      ]
    },
    env: {
      ...responseStore.env,
      ASSETS: bindings.assets(),
      APP_ENV: bindings.text(environment.appEnv),
      API: bindings.worker({ worker: environment.apiWorker }),
      MAINTENANCE: bindings.kv({ id: environment.maintenanceNamespaceId }),
      ANALYTICS_EVENTS: bindings.analyticsEngineDataset({
        name: environment.analyticsDataset
      }),
      // Cloudflare Images is paid for and shared, so one account allocating
      // uploads in a loop is held to a burst and a per-minute ceiling.
      IMAGE_UPLOAD_BURST_LIMIT: bindings.rateLimit({
        namespace: environment.imageUploadBurstNamespace,
        simple: { limit: 10, period: 10 }
      }),
      IMAGE_UPLOAD_LIMIT: bindings.rateLimit({
        namespace: environment.imageUploadNamespace,
        simple: { limit: 30, period: 60 }
      })
    },
    exports: {
      ...responseStore.exports,
      DOQueueHandler: exports.durableObject({ state: 'deleted' }),
      DOShardedTagCache: exports.durableObject({ state: 'deleted' })
    }
  };
}

async function selectWorker(mode: string | undefined, isPreview: boolean) {
  if (isPreview) {
    return defineWebWorker('dev-qoodish-web', PREVIEW);
  }

  // The e2e build trusts the Auth emulator's unsigned ID tokens, so it is a
  // worker of its own with no domain, bound to the e2e API worker.
  if (mode === 'e2e') {
    return {
      ...(await defineWebWorker('e2e-qoodish-web', {
        ...DEVELOPMENT,
        apiWorker: 'e2e-qoodish-api'
      })),
      triggers: [triggers.queue({ name: DEVELOPMENT.visibilityChangesQueue })],
      workersDev: false,
      previewUrls: false
    };
  }

  if (mode === 'production') {
    return {
      ...(await defineWebWorker('prod-qoodish-web', PRODUCTION)),
      triggers: [triggers.queue({ name: PRODUCTION.visibilityChangesQueue })],
      workersDev: false,
      previewUrls: false,
      domains: ['qoodish.com']
    };
  }

  return {
    ...(await defineWebWorker('dev-qoodish-web', DEVELOPMENT)),
    triggers: [triggers.queue({ name: DEVELOPMENT.visibilityChangesQueue })],
    workersDev: false,
    previewUrls: true,
    domains: ['dev.qoodish.com']
  };
}

export default defineConfig(async ({ mode, isPreview }) => ({
  accountId: ACCOUNT_ID,
  worker: await selectWorker(mode, isPreview)
}));
