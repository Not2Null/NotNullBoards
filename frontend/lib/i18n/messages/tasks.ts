// “My tasks”: what is assigned to me in every team.
import type { Messages, Translation } from '../types';

export const en = {
  'tasks.title': 'My tasks',
  'tasks.lede': 'Everything assigned to you, from all your teams, by the day it is due.',
  'tasks.loading': 'Loading your tasks',
  'tasks.overdue': 'Overdue',
  'tasks.today': 'Today',
  'tasks.upcoming': 'Upcoming',
  'tasks.none': 'No date',
  'tasks.count': { one: '{count} task', other: '{count} tasks' },
  'tasks.where': '{board} · {list} · {workspace}',
  'tasks.emptyTitle': 'Nothing is assigned to you',
  'tasks.emptyBody': 'When somebody gives you a task, or you take one, it waits here with its date.',
  'tasks.open': 'Go to your boards',
  'tasks.more': 'Show more tasks',
} as const satisfies Messages;

export const ar: Translation<typeof en> = {
  'tasks.title': 'مهامي',
  'tasks.lede': 'كل ما أُسند إليك في جميع فرقك، مرتّبًا بحسب موعد الإنجاز.',
  'tasks.loading': 'جارٍ تحميل مهامك',
  'tasks.overdue': 'متأخرة',
  'tasks.today': 'اليوم',
  'tasks.upcoming': 'قادمة',
  'tasks.none': 'دون موعد',
  'tasks.count': { zero: 'لا مهام', one: 'مهمة واحدة', two: 'مهمتان', few: '{count} مهام', many: '{count} مهمة', other: '{count} مهمة' },
  'tasks.where': '{board} · {list} · {workspace}',
  'tasks.emptyTitle': 'لا مهام مسندة إليك',
  'tasks.emptyBody': 'حين يسند إليك أحدهم مهمة، أو تأخذها بنفسك، تنتظرك هنا مع موعدها.',
  'tasks.open': 'الانتقال إلى لوحاتك',
  'tasks.more': 'عرض مزيد من المهام',
};
