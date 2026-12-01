import { createClient } from '../../../core/protocol/contract';
import { dayMilliseconds } from '../../../ui/lib/dates';
import { scheduleContract } from '../contract';

export const scheduleClient = createClient(scheduleContract, window.dela?.bridge);
export const shanghaiDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
export const shanghaiClock = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Shanghai',
});
export const dayFrom = (day: string) => Date.parse(`${day}T00:00:00+08:00`);
export const addScheduleDays = (day: string, amount: number) =>
  shanghaiDay.format(dayFrom(day) + amount * dayMilliseconds);
