import type { ModuleDefinition } from './module';
import { chatModule } from '../modules/chat';
import { mailModule } from '../modules/mail';
import { notepadsModule } from '../modules/notepads';
import { notificationsModule } from '../modules/notifications';
import { onboardingModule } from '../modules/onboarding';
import { previewModule } from '../modules/preview';
import { readerModule } from '../modules/reader';
import { remotesModule } from '../modules/remotes';
import { searchModule } from '../modules/search';
import { settingsModule } from '../modules/settings';
import { terminalModule } from '../modules/terminal';
import { todoModule } from '../modules/todo';
import { updateModule } from '../modules/update';
import { workspaceModule } from '../modules/workspace';
import { sysuCommunityModule } from '../sysu/community';
import { sysuAccountModule } from '../sysu/account';
import { sysuCoursesModule } from '../sysu/courses';
import { sysuTimetableModule } from '../sysu/timetable';

export const modules: ModuleDefinition[] = [
  workspaceModule,
  previewModule,
  readerModule,
  notepadsModule,
  remotesModule,
  terminalModule,
  chatModule,
  mailModule,
  settingsModule,
  updateModule,
  onboardingModule,
  searchModule,
  todoModule,
  notificationsModule,
  sysuTimetableModule,
  sysuCommunityModule,
  sysuCoursesModule,
  sysuAccountModule,
];
