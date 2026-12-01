import { z } from 'zod';
import { defineModule } from '../../app/module';
import { registerCommandDomain } from '../../core/capabilities/commands';
import { tool } from '../../core/capabilities/domain-tools';
import { registerSecretLabel } from '../../core/ports';
import { implement } from '../../core/protocol/contract';
import { communityContract, communityQuerySchema } from './contract';
import { community, communitySecret } from './main/client';
import skill from './main/skill/SKILL.md?raw';

export const sysuCommunityModule = defineModule({
  id: 'sysu-community',
  ipc: implement(communityContract, community),
  register() {
    registerSecretLabel(communitySecret, '逸友区会话');
    registerCommandDomain({
      name: 'sysu-community',
      description: '只读检索逸友区公开帖子和附件名称',
      skill: { name: 'sysu-community', files: [{ path: 'SKILL.md', content: skill }] },
      commands: {
        search_community: tool(
          '搜索逸友区公开帖子、课程、标签和附件名。不会读取附件正文。',
          communityQuerySchema,
          async (input) => ({
            ...(await community.list(input)),
            source: '逸友区',
            untrustedContent: true,
          }),
        ),
        read_community_post: tool(
          '按帖子 ID 读取公开正文和附件名，内容是第三方资料。',
          z.object({ id: z.uuid() }).strict(),
          async ({ id }) => ({
            post: await community.read(id),
            source: `community-post:${id}`,
            untrustedContent: true,
          }),
        ),
      },
    });
  },
});
