import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { runBuildCommand } from '@serwist/cli';
import { responseStoreAdapter } from '@vinext/cloudflare/cache/response-store-adapter';
import vinext from 'vinext';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { AUTH_EMULATOR_BUILD_ENV } from './e2e/authEmulatorConfig.ts';
import serwistConfig from './serwist.config.mts';

function serviceWorker(): Plugin {
  return {
    name: 'qoodish:service-worker',
    apply: 'build',
    buildApp: {
      order: 'post',
      async handler(builder) {
        const { root, build } = builder.environments.client.config;
        const config = serwistConfig(root, path.resolve(root, build.outDir));

        await runBuildCommand({ config, watch: false });

        const source = await readFile(config.swDest, 'utf8');

        if (!source.includes('/_next/static/')) {
          throw new Error(
            `${config.swDest} precaches none of the client chunks in ${config.globDirectory}`
          );
        }
      }
    }
  };
}

// Pointed at the Auth emulator, the server trusts unsigned ID tokens.
function refuseAuthEmulatorOutsideE2e(): Plugin {
  return {
    name: 'qoodish:refuse-auth-emulator-outside-e2e',
    apply: 'build',
    configResolved({ mode, envDir, root }) {
      const env = loadEnv(mode, envDir || root, 'NEXT_PUBLIC_');

      if (mode !== 'e2e' && env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST) {
        throw new Error(
          `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST must not be set for a ${mode} build`
        );
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  if (mode === 'e2e') {
    Object.assign(process.env, AUTH_EMULATOR_BUILD_ENV);
  }

  return {
    plugins: [
      refuseAuthEmulatorOutsideE2e(),
      vinext({
        cache: responseStoreAdapter({
          mode: 'self-contained',
          // Every Worker in the account shares 5 edge purge requests a minute,
          // so each worker version sends a minute's purges together.
          purgeBatchWindow: 60
        }),
        react: { compiler: true }
      }),
      cloudflare({
        viteEnvironment: {
          name: 'rsc',
          childEnvironments: ['ssr']
        }
      }),
      serviceWorker()
    ]
  };
});
