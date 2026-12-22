// “Updates”: what others did that concerns me.
import type { Messages, Translation } from '../types';

export const en = {
  'updates.title': 'Updates',
  'updates.lede': 'When somebody assigns you a task, mentions you, or comments on a task you are part of.',
  'updates.loading': 'Loading your updates',
  'updates.assigned': '{name} assigned this to you',
  'updates.mentionedComment': '{name} mentioned you in a comment',
  'updates.mentionedDescription': '{name} mentioned you in the description',
  'updates.commented': '{name} commented',
  'updates.unreadMark': 'Unread',
  'updates.unreadCount': { one: '{count} unread', other: '{count} unread' },
  'updates.markRead': 'Mark read',
  'updates.markReadLabel': 'Mark updates of “{title}” as read',
  'updates.markAll': 'Mark all read',
  'updates.where': '{board} · {workspace}',
  'updates.archived': 'archived',
  'updates.emptyTitle': 'You’re all caught up',
  'updates.emptyBody': 'What others do on your tasks shows up here as it happens.',
  'updates.more': 'Show older updates',
  'updates.someone': 'Somebody',
} as const satisfies Messages;

export const ar: Translation<typeof en> = {
  'updates.title': 'المستجدات',
  'updates.lede': 'حين يسند إليك أحدهم مهمة، أو يذكرك، أو يعلّق على مهمة تشارك فيها.',
  'updates.loading': 'جارٍ تحميل المستجدات',
  'updates.assigned': 'أسند {name} هذه المهمة إليك',
  'updates.mentionedComment': 'ذكرك {name} في تعليق',
  'updates.mentionedDescription': 'ذكرك {name} في الوصف',
  'updates.commented': 'علّق {name}',
  'updates.unreadMark': 'غير مقروء',
  'updates.unreadCount': { zero: 'لا شيء غير مقروء', one: 'واحد غير مقروء', two: 'اثنان غير مقروءين', few: '{count} غير مقروءة', many: '{count} غير مقروءًا', other: '{count} غير مقروء' },
  'updates.markRead': 'تعليم كمقروء',
  'updates.markReadLabel': 'تعليم مستجدات «{title}» كمقروءة',
  'updates.markAll': 'تعليم الكل كمقروء',
  'updates.where': '{board} · {workspace}',
  'updates.archived': 'مؤرشفة',
  'updates.emptyTitle': 'لا جديد لديك',
  'updates.emptyBody': 'ما يفعله الآخرون في مهامك يظهر هنا فور حدوثه.',
  'updates.more': 'عرض المستجدات الأقدم',
  'updates.someone': 'أحدهم',
};
