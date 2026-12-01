import { DOMParser } from '@xmldom/xmldom';
import type { Element } from '@xmldom/xmldom';
import { unzipSync } from 'fflate';
import type { WordTimetableCell, WordTimetableTable } from './sysu-timetable-import';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const STRICT_WORD = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const PACKAGE = 'http://schemas.microsoft.com/office/2006/xmlPackage';
const MAX_XML = 2 * 1024 * 1024;

function children(element: Element, namespace: string, localName: string): Element[] {
  return Array.from(element.childNodes).filter(
    (node): node is Element =>
      node.nodeType === 1 && node.namespaceURI === namespace && node.localName === localName,
  );
}

export function readWordTables(bytes: Uint8Array): {
  format: 'docx' | 'word-xml';
  tables: readonly WordTimetableTable[];
  text: string;
} | null {
  let xml: string;
  let format: 'docx' | 'word-xml' = 'word-xml';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let content: Uint8Array | undefined;
    try {
      content = unzipSync(bytes, {
        filter: (file) => {
          if (file.name !== 'word/document.xml') return false;
          if (file.originalSize > MAX_XML) throw new Error('课表正文过大，请拆分文档后重试。');
          return true;
        },
      })['word/document.xml'];
    } catch {
      throw new Error('Word 文档无法读取，可能已损坏、加密或正文超过 2 MB。');
    }
    if (!content) return null;
    xml = new TextDecoder('utf-8', { fatal: true }).decode(content);
    format = 'docx';
  } else {
    try {
      const encoding =
        bytes[0] === 0xff && bytes[1] === 0xfe
          ? 'utf-16le'
          : bytes[0] === 0xfe && bytes[1] === 0xff
            ? 'utf-16be'
            : 'utf-8';
      xml = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
    if (!xml.trimStart().startsWith('<')) return null;
  }
  if (xml.length > MAX_XML || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new Error('Word 课表正文过大或含不支持的 XML 声明，请重新导出。');
  let root: Element;
  try {
    root = new DOMParser({
      onError: () => {
        throw new Error('invalid XML');
      },
    }).parseFromString(xml, 'application/xml').documentElement!;
  } catch {
    throw new Error('Word 课表 XML 结构无效，请从教务系统重新导出。');
  }
  let document: Element | undefined = root;
  if (root.namespaceURI === PACKAGE && root.localName === 'package') {
    const part = children(root, PACKAGE, 'part').find(
      (part) => part.getAttributeNS(PACKAGE, 'name') === '/word/document.xml',
    );
    const data = part && children(part, PACKAGE, 'xmlData')[0];
    document =
      data &&
      Array.from(data.childNodes).find(
        (node): node is Element =>
          node.nodeType === 1 &&
          node.localName === 'document' &&
          [WORD, STRICT_WORD].includes(node.namespaceURI ?? ''),
      );
  }
  if (
    !document ||
    document.localName !== 'document' ||
    ![WORD, STRICT_WORD].includes(document.namespaceURI ?? '')
  )
    return null;
  const namespace = document.namespaceURI!;
  const body = children(document, namespace, 'body')[0];
  if (!body) throw new Error('Word 课表没有正文，请重新导出。');
  const paragraphText = (paragraph: Element) =>
    Array.from(paragraph.getElementsByTagNameNS(namespace, 't'))
      .map((node) => node.textContent ?? '')
      .join('');
  const tables: WordTimetableTable[] = [];
  for (const table of Array.from(body.getElementsByTagNameNS(namespace, 'tbl'))) {
    const rows = children(table, namespace, 'tr');
    const cells: {
      row: number;
      column: number;
      rowSpan: number;
      columnSpan: number;
      paragraphs: string[];
    }[] = [];
    let active = new Map<string, (typeof cells)[number]>();
    let columnCount = children(
      children(table, namespace, 'tblGrid')[0] ?? table,
      namespace,
      'gridCol',
    ).length;
    if (rows.length > 200) throw new Error('Word 课表行数过多，请拆分文档后重试。');
    for (const [row, tr] of rows.entries()) {
      const trProperties = children(tr, namespace, 'trPr').flatMap((property) =>
        children(property, namespace, 'gridBefore'),
      );
      let column = Number(trProperties.at(-1)?.getAttributeNS(namespace, 'val') ?? 0);
      const next = new Map<string, (typeof cells)[number]>();
      for (const cell of children(tr, namespace, 'tc')) {
        const properties = children(cell, namespace, 'tcPr');
        const span = properties
          .flatMap((property) => children(property, namespace, 'gridSpan'))
          .at(-1);
        const merge = properties
          .flatMap((property) => children(property, namespace, 'vMerge'))
          .at(-1);
        const columnSpan = Number(span?.getAttributeNS(namespace, 'val') ?? 1);
        if (
          !Number.isInteger(column) ||
          column < 0 ||
          !Number.isInteger(columnSpan) ||
          columnSpan < 1 ||
          column + columnSpan > 512
        )
          throw new Error('Word 课表列宽或合并单元格无效，请重新导出。');
        const key = `${column}:${columnSpan}`;
        const paragraphs = children(cell, namespace, 'p')
          .map(paragraphText)
          .map((text) => text.trim())
          .filter(Boolean);
        if (merge && merge.getAttributeNS(namespace, 'val') !== 'restart') {
          const previous = active.get(key);
          if (!previous || paragraphs.length)
            throw new Error('Word 课表纵向合并不完整，请重新导出文件。');
          previous.rowSpan++;
          next.set(key, previous);
        } else {
          const value: WordTimetableCell = { row, column, rowSpan: 1, columnSpan, paragraphs };
          const mutable = { ...value, paragraphs };
          cells.push(mutable);
          if (merge) next.set(key, mutable);
        }
        column += columnSpan;
      }
      active = next;
      columnCount = Math.max(columnCount, column);
    }
    tables.push({ rowCount: rows.length, columnCount, cells });
  }
  return {
    format,
    tables,
    text: Array.from(body.children)
      .filter((element) => element.namespaceURI === namespace)
      .flatMap((element) => {
        if (element.localName === 'p') return [paragraphText(element)];
        if (element.localName !== 'tbl') return [];
        return children(element, namespace, 'tr').map((row) =>
          children(row, namespace, 'tc')
            .map((cell) => children(cell, namespace, 'p').map(paragraphText).join(' '))
            .join('\t'),
        );
      })
      .join('\n'),
  };
}
