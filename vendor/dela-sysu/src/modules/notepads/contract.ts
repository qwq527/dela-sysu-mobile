import { z } from 'zod';
import { defineContract } from '../../core/protocol/contract';
import type { WorkspaceEntry } from '../workspace/contract';

export const notepadColors = ['paper', 'sand', 'sage', 'blue', 'rose'] as const;
export const notepadInput = z.object({
  id: z.uuid(),
  title: z.string().trim().max(120),
  text: z.string().max(200000),
  color: z.enum(notepadColors),
  pinned: z.boolean(),
  courseProjectId: z.uuid().nullable(),
});
export type NotepadInput = z.infer<typeof notepadInput>;
export type Notepad = NotepadInput & { updatedAt: string };

export const notepadContract = defineContract('notepads', {
  list: { input: z.undefined(), output: z.custom<Notepad[]>() },
  save: { input: notepadInput, output: z.custom<Notepad>() },
  remove: { input: z.uuid(), output: z.undefined() },
  copyToMarkdown: { input: z.uuid(), output: z.custom<WorkspaceEntry>() },
});

declare module '../../app/module' {
  interface NavTargets {
    notepads: { projectId?: string };
  }
}
