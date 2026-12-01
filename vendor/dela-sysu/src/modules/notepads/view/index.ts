import { StickyNote } from 'lucide-react';
import { defineView } from '../../../app/module';
import { NotepadsView } from './NotepadsView';

export const notepadsView = defineView({
  pages: {
    notepads: {
      component: NotepadsView,
      nav: { label: '便签', icon: StickyNote },
    },
  },
});
