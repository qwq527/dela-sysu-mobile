import { CalendarDays } from 'lucide-react';
import { defineView } from '../../../app/module';
import { TimetableView } from './TimetableView';

export const sysuTimetableView = defineView({
  pages: {
    sysuTimetable: {
      component: TimetableView,
      nav: { label: '中大课表', icon: CalendarDays },
    },
  },
});
