import { strToU8, zipSync } from 'fflate';

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const cell = (text = '', properties = '') => `<w:tc>${properties}${paragraph(text)}</w:tc>`;
const properties = (contents: string) =>
  `<w:tcPr><w:tcW w:w="100"/></w:tcPr><w:tcPr>${contents}</w:tcPr>`;

export function syntheticWordDocument(): string {
  const header = [
    cell(),
    cell('星期日'),
    cell('星期一', properties('<w:gridSpan w:val="2"/>')),
    ...['二', '三', '四', '五', '六'].map((day) => cell(`星期${day}`)),
  ].join('');
  const first = [
    `<w:tc>${paragraph('第1节')}${paragraph('06:25~07:05')}</w:tc>`,
    cell(),
    cell(
      '1-2每周/本(专必)合成示例课程/示例教师/示例教室/20人',
      properties('<w:gridSpan w:val="2"/><w:vMerge w:val="restart"/>'),
    ),
    ...Array.from({ length: 5 }, () => cell()),
  ].join('');
  const second = [
    `<w:tc>${paragraph('第2节')}${paragraph('07:15~07:55')}</w:tc>`,
    cell(),
    cell('', properties('<w:gridSpan w:val="2"/><w:vMerge/>')),
    ...Array.from({ length: 5 }, () => cell()),
  ].join('');
  return `<w:document xmlns:w="${wordNamespace}"><w:body><w:tbl><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(9)}</w:tblGrid><w:tr>${header}</w:tr><w:tr>${first}</w:tr><w:tr>${second}</w:tr></w:tbl></w:body></w:document>`;
}

export function syntheticFlatOpc(document = syntheticWordDocument()): Uint8Array {
  return strToU8(
    `\uFEFF<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Word.Document"?><pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage"><pkg:part pkg:name="/word/document.xml"><pkg:xmlData>${document}</pkg:xmlData></pkg:part></pkg:package>`,
  );
}

export function syntheticDocx(document = syntheticWordDocument()): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    'word/document.xml': strToU8(document),
  });
}
