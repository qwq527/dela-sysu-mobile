import { GraduationCap } from 'lucide-react';
import { defineView } from '../../../app/module';
import { CampusView } from './CampusView';

declare module '../../../app/module' {
  interface NavTargets {
    campus: Record<never, never>;
  }
}

export const sysuCampusView = defineView({
  pages: {
    campus: {
      component: CampusView,
      nav: { label: '中大校园', icon: GraduationCap },
    },
  },
});
