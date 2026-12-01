import { z } from 'zod';
import { defineContract } from '../../core/protocol/contract';

export const communityEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9._-]{0,63}@mail2\.sysu\.edu\.cn$/,
    '请使用已连接的中大学生邮箱（@mail2.sysu.edu.cn）',
  );
export const communityKindSchema = z.enum(['discussion', 'material']);
export const communityQuerySchema = z
  .object({
    query: z.string().trim().max(200).default(''),
    kind: communityKindSchema.optional(),
    course: z.string().trim().max(120).default(''),
    offset: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();
export const communityAttachmentSchema = z.object({
  id: z.uuid(),
  name: z.string().max(200),
  size: z
    .number()
    .int()
    .min(0)
    .max(20 * 1024 * 1024),
});
export const communityPostSchema = z.object({
  id: z.uuid(),
  title: z.string().max(160),
  body: z.string().max(30_000),
  kind: communityKindSchema,
  course: z.string().max(120),
  tags: z.array(z.string().max(30)).max(5),
  author: z.object({ id: z.uuid(), nickname: z.string().max(40) }),
  createdAt: z.string().datetime(),
  attachments: z.array(communityAttachmentSchema).max(5),
});
export const communityPageSchema = z.object({
  items: z.array(communityPostSchema).max(20),
  total: z.number().int().min(0),
  nextOffset: z.number().int().min(0).nullable(),
});
export const communityIdentitySchema = z.object({
  id: z.uuid(),
  email: communityEmailSchema,
  nickname: z.string().min(1).max(40),
  verifiedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});
export const communityDraftSchema = z
  .object({
    requestId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1).max(30_000),
    kind: communityKindSchema,
    course: z.string().trim().max(120),
    tags: z.array(z.string().trim().min(1).max(30)).max(5),
  })
  .strict();
export const communityFileExtensions = ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md', 'zip'] as const;
export type CommunityPost = z.infer<typeof communityPostSchema>;
export type CommunityPage = z.infer<typeof communityPageSchema>;
export type CommunityIdentity = z.infer<typeof communityIdentitySchema>;
export type CommunityQuery = z.input<typeof communityQuerySchema>;
export const communityDefaultServer = 'https://api.sysuschedule.cn';
export const communityFileLimit = 20 * 1024 * 1024;
export const communityTotalLimit = 30 * 1024 * 1024;
export const communityFileCount = 5;

const communityFiles = z
  .array(
    z.object({
      name: z
        .string()
        .min(1)
        .max(200)
        .refine(
          (name) =>
            !/[<>:"/\\|?*]/.test(name) &&
            communityFileExtensions.some((extension) =>
              name.toLowerCase().endsWith(`.${extension}`),
            ),
          '附件文件名或格式不受支持',
        ),
      bytes: z
        .instanceof(Uint8Array)
        .refine(
          (bytes) => bytes.byteLength > 0 && bytes.byteLength <= communityFileLimit,
          '单个附件不能超过 20 MB 或为空',
        ),
    }),
  )
  .max(communityFileCount)
  .refine(
    (files) =>
      files.reduce((total, file) => total + file.bytes.byteLength, 0) <= communityTotalLimit,
    '每帖附件合计不能超过 30 MB',
  );

export const communityPublishSchema = communityDraftSchema.extend({
  confirmedPublic: z.literal(true),
  attachments: communityFiles,
});
export type CommunityDraft = z.input<typeof communityPublishSchema>;

export const challengeSchema = z.object({
  challengeId: z.uuid(),
  expiresAt: z.iso.datetime(),
  retryAfter: z.number().int().min(0).max(86400),
});
export const verifySchema = z
  .object({
    challengeId: z.uuid(),
    code: z.string().regex(/^\d{6}$/, '验证码为六位数字'),
    nickname: z.string().trim().min(1).max(40),
  })
  .strict();
export interface CommunityState {
  serverUrl: string;
  localMailAddress: string | null;
  identity: CommunityIdentity | null;
  connectionError: string | null;
  hasLocalSession: boolean;
}

const state = z.custom<CommunityState>();
export const communityContract = defineContract('sysu-community', {
  state: { input: z.undefined(), output: state },
  configure: { input: z.string().trim().max(500), output: state },
  list: { input: communityQuerySchema, output: communityPageSchema },
  read: { input: z.uuid(), output: communityPostSchema },
  requestCode: { input: z.undefined(), output: challengeSchema },
  verify: { input: verifySchema, output: state },
  logout: { input: z.undefined(), output: state },
  forget: { input: z.undefined(), output: state },
  deleteAccount: { input: z.undefined(), output: state },
  publish: { input: communityPublishSchema, output: communityPostSchema },
  remove: { input: z.uuid(), output: z.undefined() },
  download: { input: communityAttachmentSchema, output: z.boolean() },
});

declare module '../../app/module' {
  interface NavTargets {
    community: { postId?: string };
  }
}
