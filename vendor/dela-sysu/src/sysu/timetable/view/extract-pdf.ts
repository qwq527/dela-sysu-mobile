import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

declare const __PDF_ASSET_DIR__: string;

export async function extractSchedulePdf(bytes: Uint8Array): Promise<string> {
  GlobalWorkerOptions.workerSrc = workerUrl;
  const assets = new URL(
    import.meta.env.DEV ? '/@fs/' + __PDF_ASSET_DIR__ + '/' : './pdfjs/',
    window.location.href,
  ).href;
  const task = getDocument({
    data: bytes,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 80) throw new Error('每次最多读取 80 页 PDF，请拆分文件。');
    let text = '';
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const { items } = await page.getTextContent();
      text += items
        .flatMap((item) => ('str' in item ? [item.str, item.hasEOL ? '\n' : ' '] : []))
        .join('');
      text += '\n';
      if (text.length > 200000) throw new Error('课表文字超过 20 万字，请拆分文件。');
    }
    if (!text.trim())
      throw new Error('PDF 中没有可提取的文字。请导出可复制文字的 PDF 或 Word 课表。');
    return text;
  } finally {
    await task.destroy();
  }
}
