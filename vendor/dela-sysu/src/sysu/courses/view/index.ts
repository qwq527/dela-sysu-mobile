import { BookOpen } from 'lucide-react';
import { defineView } from '../../../app/module';
import { CoursesView } from './CoursesView';

export const sysuCoursesView = defineView({
  pages: {
    sysuCourses: {
      component: CoursesView,
      nav: { label: '我的课程', icon: BookOpen },
    },
  },
});
