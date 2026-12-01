// 打包网关：Dela 的命令域用 `?raw` 载入 Skill 文本，Vite 之外要自己补这个小插件。
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const rawText = {
  name: 'raw-text',
  setup(context: import('esbuild').PluginBuild) {
    context.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: resolve(dirname(args.importer), args.path.replace(/\?raw$/, '')),
      namespace: 'raw',
    }));
    context.onLoad({ filter: /.*/, namespace: 'raw' }, async (args) => ({
      contents: await readFile(args.path, 'utf8'),
      loader: 'text',
    }));
  },
};

async function main() {
  await build({
    entryPoints: ['src/main.ts'],
    outfile: 'dist/main.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    sourcemap: true,
    logLevel: 'info',
    plugins: [rawText],
    // 手机运行时没有原生 sqlite：把 better-sqlite3 换成 node:sqlite 兼容层。
    alias: {
      'better-sqlite3': resolve('src/sqlite-shim.ts'),
    },
    external: [
      'node-pty',
      'imapflow',
      'nodemailer',
      '@earendil-works/*',
      'openai',
      'typebox',
    ],
  });
}

void main();

