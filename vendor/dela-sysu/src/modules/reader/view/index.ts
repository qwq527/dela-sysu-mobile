import { BookOpenText } from 'lucide-react';
import { defineView } from '../../../app/module';
import { ReaderView } from './ReaderView';

export const readerView = defineView({
  pages: {
    reader: {
      component: ReaderView,
      nav: { label: '文献阅读', icon: BookOpenText },
    },
  },
});
