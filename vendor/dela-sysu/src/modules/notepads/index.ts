import { defineModule } from '../../app/module';
import { implement } from '../../core/protocol/contract';
import { notepadContract } from './contract';
import { notepadSchema } from './data/schema';
import { copyNotepadToMarkdown, listNotepads, removeNotepad, saveNotepad } from './main/store';

export { listNotepads };

export const notepadsModule = defineModule({
  id: 'notepads',
  schema: notepadSchema,
  ipc: implement(notepadContract, {
    list: listNotepads,
    save: saveNotepad,
    remove: removeNotepad,
    copyToMarkdown: copyNotepadToMarkdown,
  }),
});
