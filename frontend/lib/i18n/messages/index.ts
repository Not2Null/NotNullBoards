// The whole catalogue. Each area has its own file with the English and the Arabic side by side; a new word goes into
// both objects of one file. A missing or extra key is a type error; tests/unit/i18n.test.ts checks placeholders.
import * as auth from './auth.ts';
import * as board from './board.ts';
import * as common from './common.ts';
import * as errors from './errors.ts';
import * as invite from './invite.ts';
import * as landing from './landing.ts';
import * as shell from './shell.ts';
import * as task from './task.ts';
import * as tasks from './tasks.ts';
import * as updates from './updates.ts';
import * as workspace from './workspace.ts';

export const areas = { auth, board, common, errors, invite, landing, shell, task, tasks, updates, workspace };

const en = { ...auth.en, ...board.en, ...common.en, ...errors.en, ...invite.en, ...landing.en, ...shell.en, ...task.en, ...tasks.en, ...updates.en, ...workspace.en };
const ar: Record<keyof typeof en, unknown> = { ...auth.ar, ...board.ar, ...common.ar, ...errors.ar, ...invite.ar, ...landing.ar, ...shell.ar, ...task.ar, ...tasks.ar, ...updates.ar, ...workspace.ar };

export type English = typeof en;
export type Key = keyof English;
export const catalogue = { en, ar: ar as Record<Key, string | import('../types').Plural> };
