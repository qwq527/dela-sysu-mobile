import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { provideTestHostPorts } from '../../../../core/test/host-mock';
import { scheduleSchema } from '../../data/schema';
import { previewWord } from '../import';
import { listLessons, saveLessons } from '../store';
import { syntheticDocx, syntheticFlatOpc } from './fixtures/sysu-word';

it.each([syntheticFlatOpc(), syntheticDocx()])('按北京时间展开教务 Word 合并单元格', (bytes) => {
  expect(() => previewWord(bytes, '2026-09-08')).toThrow('第一周的周一');
  const { events, issues } = previewWord(bytes, '2026-09-07');
  expect(issues).toEqual([]);
  expect(events).toEqual(
    ['2026-09-06', '2026-09-13'].map((utcDay) => ({
      title: '合成示例课程',
      startAt: `${utcDay}T22:25:00.000Z`,
      endAt: `${utcDay}T23:55:00.000Z`,
      location: '示例教室',
      teacher: '示例教师',
    })),
  );
});

it('导入可重试，保存后的课表保留地点与教师，区间端点相接不会重复显示', () => {
  const db = new Database(':memory:');
  try {
    for (const sql of scheduleSchema.tables) db.exec(sql);
    provideTestHostPorts({ database: () => db });
    const { events } = previewWord(syntheticFlatOpc(), '2026-09-07');
    expect(saveLessons([...events])).toEqual({ imported: 2, skipped: 0 });
    expect(saveLessons([...events].reverse())).toEqual({ imported: 0, skipped: 2 });
    expect(
      listLessons({
        rangeStart: '2026-09-06T16:00:00.000Z',
        rangeEnd: '2026-09-13T16:00:00.000Z',
      }),
    ).toEqual([expect.objectContaining(events[0]!)]);
    expect(
      listLessons({
        rangeStart: events[0]!.endAt,
        rangeEnd: events[1]!.startAt,
      }),
    ).toEqual([]);
  } finally {
    db.close();
  }
});
