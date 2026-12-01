import { Cloud } from 'lucide-react';
import { defineView } from '../../../app/module';
import { AccountView } from './AccountView';

export const sysuAccountView = defineView({
  pages: {
    sysuAccount: { component: AccountView, nav: { label: '账号空间', icon: Cloud } },
  },
});
