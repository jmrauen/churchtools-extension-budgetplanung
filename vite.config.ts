import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const packageVersion = (
    JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
).version;

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd());
    const key = env.VITE_KEY || 'budgetplanung';
    if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error('VITE_KEY muss ein gültiger Extension-Key sein');
    return {
        base: `/ccm/${key}/`,
        define: { __APP_VERSION__: JSON.stringify(packageVersion) },
        plugins: [vue()],
        // Demo-Modus: ChurchTools-Client durch Beispieldaten ersetzen (npm run dev:demo).
        resolve:
            mode === 'demo'
                ? {
                      alias: {
                          '@churchtools/churchtools-client': fileURLToPath(
                              new URL('./dev/mockClient.ts', import.meta.url),
                          ),
                      },
                  }
                : undefined,
    };
});
