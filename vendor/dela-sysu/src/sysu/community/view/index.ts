import { MessageCircle } from 'lucide-react';
import { defineView } from '../../../app/module';
import { CommunityView } from './CommunityView';

export const sysuCommunityView = defineView({
  pages: {
    community: { component: CommunityView, nav: { label: '逸友区', icon: MessageCircle } },
  },
});
