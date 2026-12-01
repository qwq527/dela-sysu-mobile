export interface WordTimetableCell {
  readonly row: number;
  readonly column: number;
  readonly rowSpan: number;
  readonly columnSpan: number;
  readonly paragraphs: readonly string[];
}

export interface WordTimetableTable {
  readonly rowCount: number;
  readonly columnCount: number;
  readonly cells: readonly WordTimetableCell[];
}

export interface SysuTimetableLesson {
  readonly title: string;
  readonly weekday: number;
  readonly startPeriod: number;
  readonly endPeriod: number;
  readonly startTime: string;
  readonly endTime: string;
  readonly weeks: readonly number[];
  readonly teacher: string;
  readonly location: string;
}

export interface SysuTimetableNormalization {
  readonly text: string;
  readonly lessons: readonly SysuTimetableLesson[];
  readonly warnings: readonly string[];
  readonly sourceBlockCount: number;
  readonly courseCount: number;
}

const days = '一二三四五六日';
const textOf = (cell: WordTimetableCell) => cell.paragraphs.join('\n').trim();

function clock(value: string): string {
  const match = /^(\d{1,2})[:：](\d{2})$/.exec(value);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59)
    throw new Error('中大课表的节次钟点无效，请对照原表核对。');
  return `${match[1]!.padStart(2, '0')}:${match[2]}`;
}

function weekNumbers(value: string): number[] {
  const match = /^(\d+(?:-\d+)?(?:[,，、]\d+(?:-\d+)?)*)(每周|单周|双周)$/.exec(value);
  if (!match) throw new Error(`中大课表的周次“${value}”无法识别，请对照原表核对。`);
  const weeks = new Set<number>();
  for (const part of match[1]!.split(/[,，、]/)) {
    const [first, last = first] = part.split('-').map(Number) as [number, number?];
    if (first < 1 || last! < first || last! > 53)
      throw new Error('中大课表的周次须在1–53内且范围递增。');
    for (let week = first; week <= last!; week++) {
      if (match[2] === '单周' && week % 2 === 0) continue;
      if (match[2] === '双周' && week % 2 === 1) continue;
      weeks.add(week);
    }
  }
  if (!weeks.size) throw new Error('中大课表的周次没有包含上课周。');
  return [...weeks].sort((a, b) => a - b);
}

export function normalizeSysuTimetable(
  tables: readonly WordTimetableTable[],
): SysuTimetableNormalization | null {
  const groups = new Map<string, SysuTimetableLesson>();
  let recognized = false;
  let repeatedWeeks = false;
  let sourceBlockCount = 0;
  for (const table of tables) {
    const headers = table.cells.flatMap((cell) => {
      const match = /^星期([一二三四五六日天])$/.exec(textOf(cell));
      return match ? [{ ...cell, weekday: days.indexOf(match[1]!.replace('天', '日')) + 1 }] : [];
    });
    if (!headers.length || !table.cells.some((cell) => /^第\s*\d+\s*节/.test(textOf(cell))))
      continue;
    recognized = true;
    if (
      headers.length !== 7 ||
      new Set(headers.map((header) => header.weekday)).size !== 7 ||
      new Set(headers.map((header) => header.row)).size !== 1 ||
      headers.some((header) => header.rowSpan !== 1 || header.column < 1)
    )
      throw new Error('中大课表须有同一行的完整星期日到星期六表头，不能猜测缺失列。');
    const headerRow = headers[0]!.row;
    if (
      table.rowCount <= headerRow + 1 ||
      table.columnCount < 8 ||
      table.rowCount * table.columnCount > 100000
    )
      throw new Error('中大课表网格不完整或超过支持范围。');
    const occupied = new Set<string>();
    for (const cell of table.cells) {
      if (
        cell.row < 0 ||
        cell.column < 0 ||
        cell.rowSpan < 1 ||
        cell.columnSpan < 1 ||
        cell.row + cell.rowSpan > table.rowCount ||
        cell.column + cell.columnSpan > table.columnCount
      )
        throw new Error('中大课表合并单元格超出网格范围，请重新导出文件。');
      for (let row = cell.row; row < cell.row + cell.rowSpan; row++) {
        for (let column = cell.column; column < cell.column + cell.columnSpan; column++) {
          const key = `${row}:${column}`;
          if (occupied.has(key)) throw new Error('中大课表合并单元格互相覆盖，请重新导出文件。');
          occupied.add(key);
        }
      }
    }
    for (let row = headerRow; row < table.rowCount; row++) {
      for (let column = 0; column < table.columnCount; column++) {
        if (!occupied.has(`${row}:${column}`))
          throw new Error('中大课表存在缺失单元格，不能猜测星期或节次。');
      }
    }
    const periods = new Map<number, { period: number; start: string; end: string }>();
    let previousEnd = '';
    for (let row = headerRow + 1; row < table.rowCount; row++) {
      const cell = table.cells.find((item) => item.row === row && item.column === 0);
      const match =
        cell &&
        /^第\s*(\d+)\s*节\s*(\d{1,2}[:：]\d{2})\s*[~～–—至-]\s*(\d{1,2}[:：]\d{2})$/.exec(
          textOf(cell),
        );
      if (
        !cell ||
        !match ||
        cell.rowSpan !== 1 ||
        cell.columnSpan !== 1 ||
        Number(match[1]) !== row - headerRow
      )
        throw new Error('中大课表每一节须按顺序注明节次和明确起止钟点，不使用预设校区时间。');
      const start = clock(match[2]!);
      const end = clock(match[3]!);
      if (end <= start || (previousEnd && start < previousEnd))
        throw new Error('中大课表节次钟点顺序或范围无效，请对照原表核对。');
      periods.set(row, { period: Number(match[1]), start, end });
      previousEnd = end;
    }
    for (const cell of [...table.cells].sort((a, b) => a.row - b.row || a.column - b.column)) {
      if (cell.row <= headerRow || cell.column === 0 || !textOf(cell)) continue;
      const header = headers.find(
        (item) =>
          cell.column >= item.column &&
          cell.column + cell.columnSpan <= item.column + item.columnSpan,
      );
      if (!header) throw new Error('中大课表的课程跨越星期边界，不能猜测归属。');
      const start = periods.get(cell.row)!;
      const end = periods.get(cell.row + cell.rowSpan - 1)!;
      for (const record of textOf(cell)
        .split(/\n+/)
        .map((value) => value.trim())
        .filter(Boolean)) {
        const parts = record.split('/');
        const course = parts[1] && /^本[（(][^）)]+[）)](.+)$/.exec(parts[1]);
        if (parts.length !== 5 || !course || !/^\d+人$/.test(parts[4]!))
          throw new Error(`中大课表第${cell.row + 1}行课程内容无法识别，请保留原文核对。`);
        const lesson: SysuTimetableLesson = {
          title: course[1]!.trim().replace(/\s+/g, ' '),
          weekday: header.weekday,
          startPeriod: start.period,
          endPeriod: end.period,
          startTime: start.start,
          endTime: end.end,
          weeks: weekNumbers(parts[0]!.trim()),
          teacher: parts[2]!.trim().replace(/\s+/g, ' '),
          location: parts[3]!.trim().replace(/\s+/g, ' '),
        };
        const { weeks, ...fields } = lesson;
        sourceBlockCount++;
        const key = JSON.stringify(fields);
        const previous = groups.get(key);
        if (previous) {
          if (weeks.some((week) => previous.weeks.includes(week))) repeatedWeeks = true;
          groups.set(key, {
            ...lesson,
            weeks: [...new Set([...previous.weeks, ...weeks])].sort((a, b) => a - b),
          });
        } else groups.set(key, lesson);
      }
    }
  }
  if (!recognized) return null;
  const lessons = [...groups.values()];
  const warnings: string[] = [];
  if (repeatedWeeks) warnings.push('相同课程、教师、地点和时段的重复周次已合并，请对照原表核对。');
  const missingLocations = lessons.filter((lesson) => !lesson.location).length;
  if (missingLocations)
    warnings.push(`${missingLocations}组课程未注明地点，已保留为空，不猜测教室。`);
  for (const [index, lesson] of lessons.entries()) {
    for (const other of lessons.slice(index + 1)) {
      if (
        lesson.weekday !== other.weekday ||
        lesson.startTime >= other.endTime ||
        other.startTime >= lesson.endTime
      )
        continue;
      const common = lesson.weeks.filter((week) => other.weeks.includes(week));
      if (common.length)
        warnings.push(
          `周${days[lesson.weekday - 1]}第${common.join('、')}周存在时间重叠：“${lesson.title}”与“${other.title}”。两项均保留，请核对。`,
        );
    }
  }
  const text = [
    '课程名称\t星期\t时间\t周次\t教师\t教室\t节次',
    ...lessons.map((lesson) =>
      [
        lesson.title,
        `周${days[lesson.weekday - 1]}`,
        `${lesson.startTime}-${lesson.endTime}`,
        `${lesson.weeks.join(',')}周`,
        lesson.teacher,
        lesson.location,
        `${lesson.startPeriod}-${lesson.endPeriod}`,
      ].join('\t'),
    ),
  ].join('\n');
  return {
    text,
    lessons,
    warnings,
    sourceBlockCount,
    courseCount: new Set(lessons.map((lesson) => lesson.title)).size,
  };
}
