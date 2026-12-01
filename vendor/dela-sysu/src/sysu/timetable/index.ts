import { defineModule } from '../../app/module';
import { registerCommandDomain } from '../../core/capabilities/commands';
import { page, tool, limit, offset } from '../../core/capabilities/domain-tools';
import { implement } from '../../core/protocol/contract';
import { scheduleContract, scheduleRange } from './contract';
import { scheduleSchema } from './data/schema';
import { parseDocumentCalendar } from './main/document-calendar-import';
import { previewCalendar, previewWord } from './main/import';
import { listLessons, removeLesson, saveLessons } from './main/store';

export { listLessons };
import skill from './main/skill/SKILL.md?raw';

export const sysuTimetableModule = defineModule({
  id: 'sysu-timetable',
  schema: scheduleSchema,
  ipc: implement(scheduleContract, {
    list: listLessons,
    word: ({ bytes, semesterStart }) => previewWord(bytes, semesterStart),
    text: ({ text, semesterStart }) => parseDocumentCalendar(text, { semesterStart }),
    calendar: ({ format, text, range }) => previewCalendar(format, text, range),
    save: saveLessons,
    remove: removeLesson,
  }),
  register() {
    registerCommandDomain({
      name: 'sysu-timetable',
      description: '读取本机已导入的中大课表',
      skill: { name: 'sysu-timetable', files: [{ path: 'SKILL.md', content: skill }] },
      commands: {
        query_lessons: tool(
          '读取已导入的课程。rangeStart 与 rangeEnd 为 UTC ISO 时间，按区间查找有交集的课程。',
          scheduleRange.safeExtend({ offset, limit }),
          ({ rangeStart, rangeEnd, offset, limit }) =>
            page(listLessons({ rangeStart, rangeEnd }), offset, limit),
        ),
      },
    });
  },
});
