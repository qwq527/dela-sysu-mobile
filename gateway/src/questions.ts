// Agent 主动提问：完全权限下不拦工具，只在需要用户拿主意时问一句。
import { randomUUID } from 'node:crypto';
import type { EventHub } from './hub';

interface PendingQuestion {
  id: string;
  sessionId: string;
  question: string;
  options: string[];
  resolve: (answer: string | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class QuestionHub {
  private readonly pending = new Map<string, PendingQuestion>();

  constructor(private readonly hub: EventHub) {}

  pendingOf(sessionId: string): PendingQuestion[] {
    return [...this.pending.values()].filter((item) => item.sessionId === sessionId);
  }

  answer(id: string, answer: string): boolean {
    const request = this.pending.get(id);
    if (!request) return false;
    this.pending.delete(id);
    clearTimeout(request.timer);
    this.hub.send('mobile:question-resolved', { id, sessionId: request.sessionId });
    request.resolve(answer);
    return true;
  }

  /** 等用户回答；超时返回 null，Agent 会收到「用户没有回答」。 */
  ask(sessionId: string, question: string, options: string[]): Promise<string | null> {
    const id = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.hub.send('mobile:question-resolved', { id, sessionId, timeout: true });
        resolve(null);
      }, 300_000);
      timer.unref?.();
      this.pending.set(id, { id, sessionId, question, options, resolve, timer });
      this.hub.send('mobile:question-request', {
        id,
        sessionId,
        question,
        options,
        createdAt: new Date().toISOString(),
      });
    });
  }
}
