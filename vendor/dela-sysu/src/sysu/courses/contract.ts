import { z } from 'zod';
import { defineContract } from '../../core/protocol/contract';

const courseMetadata = {
  code: z.string().trim().max(80),
  term: z.string().trim().max(80),
  teacher: z.string().trim().max(120),
};
const saveCourse = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'),
    name: z.string().trim().min(1).max(200),
    ...courseMetadata,
  }),
  z.object({ mode: z.literal('link'), projectId: z.uuid(), ...courseMetadata }),
]);

export type CourseInput = z.input<typeof saveCourse>;
export interface Course {
  projectId: string;
  name: string;
  code: string;
  term: string;
  teacher: string;
}
export interface CourseState {
  items: Course[];
  available: { id: string; name: string }[];
}

export const coursesContract = defineContract('sysu-courses', {
  list: { input: z.undefined(), output: z.custom<CourseState>() },
  save: { input: saveCourse, output: z.custom<Course>() },
  unregister: { input: z.uuid(), output: z.undefined() },
});

declare module '../../app/module' {
  interface NavTargets {
    sysuCourses: {};
  }
}
