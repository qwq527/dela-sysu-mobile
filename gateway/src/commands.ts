// Agent 命令域：把「向用户提问」变成 dela 命令，任何权限模式下都能用。
import { z } from 'zod';
import { registerCommandDomain } from '../../vendor/dela-sysu/src/core/capabilities/commands';
import { tool } from '../../vendor/dela-sysu/src/core/capabilities/domain-tools';
import { bridgeSession } from './permissions';
import type { QuestionHub } from './questions';

const askSkill = `# 向用户提问

需要用户做选择、确认偏好或补充信息时，用 dela ask_user 提问，不要自己猜。

## 用法
\`\`\`bash
dela ask_user '{"question":"这周先做哪个作业？","options":["高数","大物","程序设计"]}'
\`\`\`

- 返回 {"answer": "..."} 表示用户的选择或回答。
- 返回 {"answered": false} 表示用户没回答（超时），按你的默认判断继续，并在回复里说明。
- 一次只问一个问题；能自己查到的不要问。
- 完全权限下这是唯一会打断用户的操作。`;

export function registerQuestionCommand(questions: QuestionHub): void {
  registerCommandDomain({
    name: 'ask',
    description: '向手机端的用户提问',
    skill: { name: 'ask-user', files: [{ path: 'SKILL.md', content: askSkill }] },
    commands: {
      ask_user: tool(
        '向用户提一个问题，可带选项；等待手机回答后返回',
        z
          .object({
            question: z.string().min(1).max(2000),
            options: z.array(z.string().min(1).max(200)).max(8).default([]),
          })
          .strict(),
        async (input) => {
          // 命令由 bash 调用；问题归属到刚刚执行 bash 的那个会话。
          const answer = await questions.ask(bridgeSession(), input.question, input.options);
          return answer === null ? { answered: false } : { answer };
        },
      ),
    },
  });
}

