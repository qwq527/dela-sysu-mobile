import { defineModule } from '../../app/module';
import { implement } from '../../core/protocol/contract';
import { coursesContract } from './contract';
import { courseSchema } from './data/schema';
import { listCourses, saveCourse, unregisterCourse } from './main/store';

export { listCourses };

export const sysuCoursesModule = defineModule({
  id: 'sysu-courses',
  schema: courseSchema,
  ipc: implement(coursesContract, {
    list: listCourses,
    save: saveCourse,
    unregister: unregisterCourse,
  }),
});
