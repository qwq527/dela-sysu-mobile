// 权限模式与工具审批：只读 / 工作区内修改 / 完全权限。
// 完全权限不打扰用户；只读直接拒绝改动；工作区模式下，越界写入与命令执行才需要确认。
import { randomUUID } from 'node:crypto';
import { live } from '../../vendor/dela-sysu/src/core/agent/session/live';
import { ensureLive } from '../../vendor/dela-sysu/src/core/agent/session/run';
import { hostPorts } from '../../vendor/dela-sysu/src/core/ports';
import type { EventHub } from './hub';
import { isReadOnlyCommand, pathInside } from './rules';

export type PermissionMode = 'read-only' | 'plan' | 'workspace' | 'full';

export const permissionModes: PermissionMode[] = ['read-only', 'plan', 'workspace', 'full'];

export const permissionLabels: Record<PermissionMode, string> = {
  'read-only': '只读',
  plan: '计划',
  workspace: '工作区',
  full: '完全权限',
};

/** Pi 内置的只读工具，任何模式都放行。 */
const readOnlyTools = new Set(['read', 'grep', 'find', 'ls', 'web_search', 'web_fetch', 'read_document']);

/** bash 工具正在执行的会话；dela 命令桥靠它把提问归属到正确的会话。 */
let activeBashSession = '';
export function bridgeSession(): string {
  return activeBashSession;
}

/** 权限模式按会话存进 workspace_settings，网关重启后仍然生效。 */
function readStoredMode(sessionId: string): PermissionMode | null {
  try {
    const row = hostPorts()
      .database()
      .prepare('SELECT value FROM workspace_settings WHERE key = ?')
      .get(`mobile.mode.${sessionId}`) as { value: string } | undefined;
    if (!row) return null;
    return permissionModes.includes(row.value as PermissionMode)
      ? (row.value as PermissionMode)
      : null;
  } catch {
    return null;
  }
}

function writeStoredMode(sessionId: string, mode: PermissionMode): void {
  try {
    hostPorts()
      .database()
      .prepare('INSERT OR REPLACE INTO workspace_settings (key, value) VALUES (?, ?)')
      .run(`mobile.mode.${sessionId}`, mode);
  } catch {
    // 数据库不可用时退回内存模式，不阻断对话。
  }
}


interface PendingApproval {
  id: string;
  sessionId: string;
  toolName: string;
  title: string;
  detail: string;
  resolve: (decision: ApprovalDecision) => void;
  timer: ReturnType<typeof setTimeout>;
}

export type ApprovalDecision = 'allow' | 'deny' | 'allow-session';

interface ToolCallContext {
  toolCall: { name: string; arguments?: unknown; id?: string };
  args?: Record<string, unknown>;
}

export class ApprovalHub {
  private readonly modes = new Map<string, PermissionMode>();
  private readonly sessionAllows = new Map<string, Set<string>>();
  private readonly pending = new Map<string, PendingApproval>();
  private readonly patched = new WeakSet<object>();

  /** 默认完全权限：跑代码、改文件、生成内容都不问，和 DSH 的默认体验一致。 */
  constructor(
    private readonly hub: EventHub,
    private readonly defaultMode: PermissionMode = 'full',
  ) {}

  modeOf(sessionId: string): PermissionMode {
    const cached = this.modes.get(sessionId);
    if (cached) return cached;
    const stored = readStoredMode(sessionId);
    const mode = stored ?? this.defaultMode;
    this.modes.set(sessionId, mode);
    return mode;
  }

  setMode(sessionId: string, mode: PermissionMode): PermissionMode {
    this.modes.set(sessionId, mode);
    writeStoredMode(sessionId, mode);
    this.hub.send('mobile:mode', { sessionId, mode });
    return mode;
  }

  allowForSession(sessionId: string, toolName: string) {
    const set = this.sessionAllows.get(sessionId) ?? new Set<string>();
    set.add(toolName);
    this.sessionAllows.set(sessionId, set);
  }

  private allowedForSession(sessionId: string, toolName: string) {
    return this.sessionAllows.get(sessionId)?.has(toolName) ?? false;
  }

  pendingOf(sessionId: string): PendingApproval[] {
    return [...this.pending.values()].filter((item) => item.sessionId === sessionId);
  }

  /** 手机点确认后调用；id 不存在说明已超时或已处理。 */
  decide(id: string, decision: ApprovalDecision): boolean {
    const request = this.pending.get(id);
    if (!request) return false;
    this.pending.delete(id);
    clearTimeout(request.timer);
    if (decision === 'allow-session') this.allowForSession(request.sessionId, request.toolName);
    this.hub.send('mobile:approval-resolved', { id, sessionId: request.sessionId, decision });
    request.resolve(decision);
    return true;
  }

  private request(sessionId: string, toolName: string, title: string, detail: string) {
    const id = randomUUID();
    return new Promise<ApprovalDecision>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.hub.send('mobile:approval-resolved', { id, sessionId, decision: 'timeout' });
        resolve('deny');
      }, 180_000);
      timer.unref?.();
      this.pending.set(id, { id, sessionId, toolName, title, detail, resolve, timer });
      this.hub.send('mobile:approval-request', {
        id,
        sessionId,
        toolName,
        title,
        detail,
        createdAt: new Date().toISOString(),
      });
    });
  }

  /** 给会话挂上审批钩子；幂等，子 Agent 会话也会被后台扫描补上。 */
  async attach(sessionId: string): Promise<void> {
    try {
      await ensureLive(sessionId);
    } catch {
      return;
    }
    this.patchAll();
  }

  patchAll() {
    for (const [sessionId, entry] of live) {
      const agent = entry.session.agent as unknown as {
        beforeToolCall?: (context: ToolCallContext, signal?: AbortSignal) => Promise<unknown>;
      };
      if (this.patched.has(agent)) continue;
      this.patched.add(agent);
      const previous = agent.beforeToolCall;
      agent.beforeToolCall = async (context, signal) => {
        const decision = await this.decideTool(sessionId, entry.cwd, context);
        if (decision.block) return { block: true, reason: decision.reason };
        return previous ? previous(context, signal) : undefined;
      };
    }
  }

  private async decideTool(
    sessionId: string,
    cwd: string,
    context: ToolCallContext,
  ): Promise<{ block: boolean; reason?: string }> {
    const mode = this.modeOf(sessionId);
    const name = context.toolCall.name;
    const args = (context.args ?? context.toolCall.arguments ?? {}) as Record<string, unknown>;

    if (mode === 'full' || readOnlyTools.has(name)) return { block: false };

    if (mode === 'plan') {
      if (name === 'bash') {
        const command = String(args.command ?? '').trim();
        if (/(^|\\s)dela\\s+ask_user(\\s|$)/.test(command)) return { block: false };
        if (isReadOnlyCommand(command)) return { block: false };
      }
      return {
        block: true,
        reason:
          '计划模式：先给出计划并让用户确认。需要执行命令或改文件时，请让用户在手机上切换到「工作区」或「完全权限」。',
      };
    }
    if (this.allowedForSession(sessionId, name)) return { block: false };

    if (name === 'bash') {
      activeBashSession = sessionId;
      const command = String(args.command ?? '').trim();
      // 向用户提问本身不改变任何东西，不该再触发一次命令确认。
      if (/(^|\s)dela\s+ask_user(\s|$)/.test(command)) return { block: false };
      if (mode === 'read-only') {
        if (isReadOnlyCommand(command)) return { block: false };
        return {
          block: true,
          reason:
            '当前会话是只读权限，已阻止这条命令。让用户在手机上切换到「工作区」或「完全权限」后再执行。',
        };
      }
      return this.ask(
        sessionId,
        name,
        '执行命令',
        command,
        '当前为工作区权限：命令需要在手机上确认。',
      );
    }

    if (name === 'write' || name === 'edit') {
      const target = String(args.path ?? args.file_path ?? args.filePath ?? '');
      if (mode === 'read-only') {
        return {
          block: true,
          reason: '当前会话是只读权限，已阻止写入。让用户切换到「工作区」或「完全权限」后再修改文件。',
        };
      }
      if (pathInside(cwd, target)) return { block: false };
      return this.ask(
        sessionId,
        name,
        name === 'write' ? '写入工作区之外的文件' : '修改工作区之外的文件',
        target || '(未提供路径)',
        '当前为工作区权限：越界修改需要在手机上确认。',
      );
    }

    return { block: false };
  }

  private async ask(
    sessionId: string,
    toolName: string,
    title: string,
    detail: string,
    reason: string,
  ): Promise<{ block: boolean; reason?: string }> {
    const decision = await this.request(sessionId, toolName, title, detail);
    if (decision === 'allow' || decision === 'allow-session') return { block: false };
    return {
      block: true,
      reason: `${reason} 用户没有允许这次 ${toolName} 调用，请改用只读操作或向用户说明。`,
    };
  }

}



