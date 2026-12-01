// Dela SYSU 移动网关：纯 Node 宿主（手机本机与桌面远端同一份代码），把 Agent 协议暴露成 HTTP + SSE。
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { provideHostPorts } from '../../vendor/dela-sysu/src/core/ports';
import { openDatabase } from '../../vendor/dela-sysu/src/app/main/database';
import { preloadPi } from '../../vendor/dela-sysu/src/core/agent/session/store';
import { shutdownSessions } from '../../vendor/dela-sysu/src/core/agent/session/run';
import { workspaceSchema } from '../../vendor/dela-sysu/src/modules/workspace/data/schema';
import { courseSchema } from '../../vendor/dela-sysu/src/sysu/courses/data/schema';
import { scheduleSchema } from '../../vendor/dela-sysu/src/sysu/timetable/data/schema';
import { todoSchema } from '../../vendor/dela-sysu/src/modules/todo/data/schema';
import { sysuTimetableModule } from '../../vendor/dela-sysu/src/sysu/timetable';
import { registerSysuCommands } from './sysu';
import { EventHub } from './hub';
import { ApprovalHub } from './permissions';
import { QuestionHub } from './questions';
import { registerQuestionCommand } from './commands';
import { createHostPorts, resolveProfile } from './ports';
import { startGateway } from './server';

// 改动追踪依赖 ripgrep；仓库自带一份就优先用，免去用户手动配 PATH。
const localBins = [
  join(__dirname, '..', '..', 'tools', 'bin'),
  join(process.cwd(), '..', 'tools', 'bin'),
  join(process.cwd(), 'tools', 'bin'),
];
for (const dir of localBins) {
  const binary = join(dir, process.platform === 'win32' ? 'rg.exe' : 'rg');
  if (existsSync(binary)) {
    process.env.PATH = `${dir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`;
    break;
  }
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const valueOf = (name: string) => {
  const prefix = `--${name}=`;
  return args.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
};

const profile = resolveProfile();
const hub = new EventHub();
const defaultMode =
  process.env.DELA_MOBILE_MODE === 'read-only' || process.env.DELA_MOBILE_MODE === 'workspace'
    ? process.env.DELA_MOBILE_MODE
    : 'full';
const approvals = new ApprovalHub(hub, defaultMode);
const questions = new QuestionHub(hub);

/** 网关只用到模块的表结构，不 import 模块入口，避免把 Electron 依赖带进来。 */
const schemaModules = [
  { id: 'workspace', schema: workspaceSchema },
  { id: 'sysu-courses', schema: courseSchema },
  { id: 'sysu-timetable', schema: scheduleSchema },
  { id: 'todo', schema: todoSchema },
];

function statePath() {
  return join(profile.root, 'mobile-gateway.json');
}

function loadToken(): string {
  const path = statePath();
  if (existsSync(path)) {
    try {
      const saved = JSON.parse(readFileSync(path, 'utf8')) as { token?: unknown };
      if (typeof saved.token === 'string' && saved.token.length >= 32) return saved.token;
    } catch {
      // 文件损坏就重新配对；带着坏配置启动比换令牌更危险。
    }
  }
  return randomBytes(32).toString('hex');
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item!.address);
}

/** 网关独占一份数据目录：同一机器上只允许一个实例，避免两个进程写同一个 dela.db。 */
function acquireLock(): boolean {
  const path = join(profile.root, 'gateway.pid');
  if (existsSync(path)) {
    const pid = Number(readFileSync(path, 'utf8'));
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        // 进程已不在，接管它的锁。
      }
    }
  }
  writeFileSync(path, String(process.pid));
  return true;
}

async function main() {
  if (!acquireLock()) {
    console.error('另一个 Dela 移动网关正在使用这份数据目录，请先退出它。');
    process.exit(1);
  }

  provideHostPorts(createHostPorts(hub, profile));
  openDatabase(schemaModules);
  sysuTimetableModule.register?.();
  registerSysuCommands();
  registerQuestionCommand(questions);
  await preloadPi();

  const token = loadToken();
  const host = flag('lan') ? '0.0.0.0' : '127.0.0.1';
  const pairingCode =
    process.env.DELA_MOBILE_CODE ?? String(Math.floor(100000 + Math.random() * 900000));
  const port = Number(valueOf('port') ?? process.env.DELA_MOBILE_PORT ?? 47821);
  const started = await startGateway({ host, port, token, pairingCode, hub, approvals, questions });

  // 子 Agent 的会话是在运行中新建的，定期补挂审批钩子。
  const sweep = setInterval(() => approvals.patchAll(), 2000);
  sweep.unref();

  const state = {
    url: `http://127.0.0.1:${started.port}`,
    lan: lanAddresses().map((address) => `http://${address}:${started.port}`),
    token,
    pairingCode,
    protocolVersion: 1,
    pid: process.pid,
    profile: profile.root,
  };
  writeFileSync(statePath(), JSON.stringify(state, null, 2));

  console.log('Dela SYSU Mobile Gateway 已启动');
  console.log(`  本机: ${state.url}`);
  for (const address of state.lan) console.log(`  局域网: ${address}`);
  console.log(`  数据: ${profile.root}`);
  console.log(`  令牌: ${token}`);

  const shutdown = async () => {
    await Promise.all([shutdownSessions(2000), started.close()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main().catch((error: unknown) => {
  console.error('网关启动失败', error);
  process.exit(1);
});





