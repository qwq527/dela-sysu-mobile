import { defineModule } from '../../app/module';
import { translateExcerpt } from '../../core/agent/pi';
import { usableLlmProviders } from '../../core/agent/providers';
import { implement } from '../../core/protocol/contract';
import { previewFileResponse, registerPreviewHost } from '../workspace';
import { readerContract, bookId } from './contract';
import { readerSchema } from './data/schema';
import {
  bookOf,
  bookPath,
  importBook,
  listBooks,
  readBook,
  recordPage,
  removeAnnotation,
  saveAnnotation,
} from './main/store';

export { bookPath, listBooks, readBook };

export const readerModule = defineModule({
  id: 'reader',
  schema: readerSchema,
  ipc: implement(readerContract, {
    list: listBooks,
    importPdf: importBook,
    state: readBook,
    page: recordPage,
    saveAnnotation,
    removeAnnotation,
    async translate(text) {
      const provider = usableLlmProviders().find((item) => item.models.length > 0);
      if (!provider) throw new Error('请在设置中启用模型并填写 API Key');
      return translateExcerpt(provider, text);
    },
  }),
  register() {
    registerPreviewHost('reader', async (request, url) => {
      const id = bookId.safeParse(url.pathname.slice(1));
      if (!id.success || !bookOf(id.data)) return new Response(null, { status: 404 });
      try {
        return await previewFileResponse(bookPath(id.data), request);
      } catch {
        return new Response(null, { status: 404 });
      }
    });
  },
});
