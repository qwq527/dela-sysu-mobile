import { z } from 'zod';
import { defineContract } from '../../core/protocol/contract';

export const accountDefaultServer = 'https://delasysu.art';
export const cloudId = z.string().regex(/^[\w.-]{1,100}$/);
export const accountEmail = z.email().trim().toLowerCase().max(254);
const count = z.number().int().nonnegative();
const page = z.number().int().min(1).max(600);
export const fileSize = 30 * 1024 * 1024;
export const fileDigest = z.string().regex(/^[0-9a-f]{64}$/);
export const recordKind = z.enum(['note', 'todo', 'event', 'course', 'position', 'annotation']);
const recordData = z.record(z.string(), z.json());
const recordKey = z.object({ kind: recordKind, id: cloudId });
export const recordChange = recordKey.extend({
  data: recordData,
  baseRevision: count,
  deleted: z.boolean().default(false),
});
export const cloudRecord = recordKey.extend({
  kind: z.union([recordKind, z.literal('session')]),
  data: recordData,
  revision: count,
  deleted: z.boolean(),
  updated: z.number(),
});
export const accountFile = z.object({
  id: cloudId,
  name: z.string().min(1).max(200),
  mime: z.string(),
  size: count.max(fileSize),
  sha: fileDigest,
  warning: z.string(),
  created: z.number(),
});
const citation = z.object({ fileId: cloudId, name: z.string(), page });
export const cloudJob = z.object({
  id: cloudId,
  session: cloudId,
  status: z.string(),
  text: z.string().default(''),
  stage: z.string().default(''),
  error: z.string().optional(),
  updated: z.number().optional(),
  citations: z.array(citation).optional(),
  approval: z
    .object({
      id: cloudId,
      action: z.string(),
      title: z.string(),
      content: z.string(),
      expires: z.number(),
    })
    .nullish(),
});
export const jobInput = z.object({
  session: cloudId,
  text: z.string().trim().min(1).max(30000),
  files: z.array(cloudId).max(5),
  mode: z.enum(['chat', 'agent', 'translate', 'summary', 'document']),
});
export const cloudMessage = z.object({
  id: cloudId,
  role: z.string(),
  seq: count,
  created: z.number(),
  text: z.string(),
  files: z.array(cloudId).optional(),
  citations: z.array(citation).optional(),
});
export const cloudFileText = z.object({ text: z.string(), pages: count.max(600) });
export const searchResult = z.object({
  id: cloudId,
  name: z.string(),
  page,
  text: z.string(),
  score: count,
});
export const challenge = z.object({ challengeId: z.uuid(), expiresIn: count, retryAfter: count });
export const cloudSnapshot = z.object({
  records: z.array(cloudRecord),
  files: z.array(accountFile),
  jobs: z.array(cloudJob),
  devices: z.array(
    z.object({ id: z.uuid(), name: z.string(), kind: z.string(), seen: z.number() }),
  ),
  model: z.object({
    configured: z.boolean(),
    model: z.string().optional(),
    baseUrl: z.string().optional(),
    vision: z.boolean().optional(),
    webSearch: z.boolean().optional(),
  }),
  serverTime: z.number(),
});
export const modelInput = z.object({
  baseUrl: z.url({ protocol: /^https?$/ }).max(1000),
  model: z.string().trim().min(1).max(150),
  apiKey: z.string().trim().max(4096).optional(),
  vision: z.boolean(),
  webSearch: z.boolean(),
});

export type CloudSnapshot = z.infer<typeof cloudSnapshot>;
export type CloudRecord = z.infer<typeof cloudRecord>;
export type RecordChange = z.output<typeof recordChange>;
export type AccountFile = z.infer<typeof accountFile>;
export type CloudJob = z.infer<typeof cloudJob>;
export type CloudMessage = z.infer<typeof cloudMessage>;
export type JobInput = z.infer<typeof jobInput>;
export type ModelInput = z.infer<typeof modelInput>;
export type RecordKind = z.infer<typeof recordKind>;
export interface PendingRecord {
  change: RecordChange;
  conflict?: CloudRecord | null;
  error?: string;
}
export interface AccountState {
  identity: { email: string; origin: string; deviceId: string } | null;
  snapshot: CloudSnapshot;
  pending: PendingRecord[];
  pendingJobs: CloudJob[];
  lastSync: number;
  connected: boolean;
  error: string;
}
export interface LocalTransferPreview {
  notes: number;
  todos: number;
  courses: number;
  events: number;
  books: { id: string; title: string }[];
  sessions: { id: string; title: string }[];
  models: { id: string; name: string; model: string }[];
}
export const transferInput = z.object({
  notes: z.boolean(),
  todos: z.boolean(),
  courses: z.boolean(),
  events: z.boolean(),
  books: z.array(fileDigest).max(200),
  sessions: z.array(z.uuid()).max(200),
  modelId: z.string().max(120).optional(),
});

const state = z.custom<AccountState>();
export const accountContract = defineContract(
  'sysu-account',
  {
    state: { input: z.undefined(), output: state },
    sendCode: {
      input: z.object({ email: accountEmail, origin: z.string().trim().max(500) }),
      output: challenge,
    },
    verify: {
      input: z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) }),
      output: state,
    },
    sync: { input: z.undefined(), output: state },
    logout: { input: z.object({ localOnly: z.boolean() }), output: state },
    revoke: { input: z.uuid(), output: state },
    saveRecord: { input: recordChange, output: state },
    resolveRecord: { input: recordKey.extend({ keepMine: z.boolean() }), output: state },
    saveModel: { input: modelInput, output: state },
    startJob: { input: jobInput, output: cloudJob },
    readJob: { input: cloudId, output: cloudJob },
    stopJob: { input: cloudId, output: state },
    approveJob: {
      input: z.object({ id: cloudId, approvalId: cloudId, approve: z.boolean() }),
      output: state,
    },
    messages: {
      input: z.object({ session: cloudId, before: count.optional() }),
      output: z.array(cloudMessage),
    },
    importFiles: { input: z.undefined(), output: z.array(cloudId) },
    openPdf: { input: cloudId, output: z.string() },
    exportFile: { input: cloudId, output: z.boolean() },
    exportAnnotations: { input: cloudId, output: z.boolean() },
    fileText: { input: z.object({ id: cloudId, page }), output: cloudFileText },
    searchFiles: {
      input: z.object({ id: cloudId.optional(), q: z.string().trim().max(500) }),
      output: z.array(searchResult),
    },
    deleteFile: { input: cloudId, output: state },
    transferPreview: { input: z.undefined(), output: z.custom<LocalTransferPreview>() },
    transfer: { input: transferInput, output: z.number() },
  },
  { state },
);

declare module '../../app/module' {
  interface NavTargets {
    sysuAccount: {};
  }
}
