'use client';

import Link from 'next/link';
import { useLiveSearchParams } from '@/lib/url-filters';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useBoard } from '@/lib/board-store';
import { useConnection } from '@/lib/connection-store';
import { readFilters, type Due } from '@/lib/filters';
import { updateUrl } from '@/lib/url-filters';
import type { Label, Member, Priority } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { IconArchive, IconBoard, IconFilter, IconHelp, IconList, IconPlus, IconSearch, IconSidebar } from '@/components/ui/icons';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/Menu';
import { IconDots } from '@/components/ui/icons';
import styles from './board.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = {
  workspaceId: string;
  boardId: string;
  view: 'board' | 'list' | 'archive';
  canEdit: boolean;
  isAdmin: boolean;
  members: Member[];
  labels: Label[];
  searchRef: RefObject<HTMLInputElement | null>;
  onNewTask: () => void;
  onOpenMenu: () => void;
  onArchiveBoard: () => void;
  onRenameBoard: () => void;
  onShortcuts: () => void;
};

export function BoardHeader({ workspaceId, boardId, view, canEdit, isAdmin, members, labels, searchRef, onNewTask, onOpenMenu, onArchiveBoard, onRenameBoard, onShortcuts }: Props) {
  const { t, list } = useT();
  const boardName = useBoard((s) => s.board?.name ?? '');
  const presence = useBoard((s) => s.presence);
  const me = useBoard((s) => s.userId);
  const live = useBoard((s) => s.live);
  const connection = useConnection((s) => s.state);
  const sp = useLiveSearchParams();
  const filters = readFilters(sp);

  // "Here" names the other people on the board, not the viewer.
  const others = presence.filter((id) => id !== me && members.some((m) => m.userId === id));
  const otherPeople = others.map((id) => members.find((m) => m.userId === id)!).filter(Boolean);

  // Filters live in the URL. Typing uses replaceState so each key doesn't add history or refetch.
  const [q, setQ] = useState(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (filters.q !== seenQ) {
    setSeenQ(filters.q);
    setQ(filters.q);
  }
  const [showFilters, setShowFilters] = useState(false); // phones only; wide screens always show them
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function setParams(patch: Parameters<typeof updateUrl>[0]) {
    updateUrl(patch);
  }

  function onSearch(value: string) {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setParams({ q: value.trimStart() }), 180);
  }

  const tab = (href: string, label: string, Icon: typeof IconBoard, current: boolean) => (
    <Link href={`${href}${sp.size ? `?${sp.toString()}` : ''}`} className={styles.tab} aria-current={current ? 'page' : undefined}>
      <Icon size={14} />
      <span style={{ marginInlineStart: 6 }}>{label}</span>
    </Link>
  );

  const base = `/w/${workspaceId}/b/${boardId}`;
  const filterCount = [filters.person, filters.label, filters.priority, filters.due !== 'any'].filter(Boolean).length;
  const filtersActive = filterCount > 0;

  return (
    <header className={styles.header}>
      <div className={styles.row}>
        <Button variant="ghost" size="small" icon className={styles.menuBtn} aria-label={t('board.openNav')} onClick={onOpenMenu} aria-controls="sidebar">
          <IconSidebar />
        </Button>
        <div className={styles.crumbs}>
          <Link href={`/w/${workspaceId}`} className={styles.crumb}>
            {t('board.workspace')}
          </Link>
          <span className={styles.sep} aria-hidden="true">
            /
          </span>
          <h1 className={styles.title}><bdi className="cut">{boardName || t('board.board')}</bdi></h1>
          {canEdit ? (
            <Menu label={t('board.options')} trigger={<IconDots />} align="start">
              <MenuItem onSelect={onRenameBoard}>{t('board.rename')}</MenuItem>
              {isAdmin ? (
                <>
                  <MenuSeparator />
                  <MenuItem danger onSelect={onArchiveBoard}>
                    {t('board.archive')}
                  </MenuItem>
                </>
              ) : null}
            </Menu>
          ) : null}
        </div>
        <nav className={styles.tabs} aria-label={t('board.views')}>
          {tab(base, t('board.tabBoard'), IconBoard, view === 'board')}
          {tab(`${base}/list`, t('board.tabList'), IconList, view === 'list')}
          {tab(`${base}/archive`, t('board.tabArchive'), IconArchive, view === 'archive')}
        </nav>
        <Button variant="ghost" size="small" className={styles.help} onClick={onShortcuts} aria-label={t('board.shortcutsButton')} title={t('board.shortcutsButton')}>
          <IconHelp size={14} />
        </Button>
        {canEdit ? (
          <Button variant="primary" size="small" onClick={onNewTask}>
            <IconPlus size={14} /> {t('board.newTask')}
          </Button>
        ) : null}
      </div>

      <div className={styles.row}>
        <div className={styles.search} role="search">
          <IconSearch size={14} className={styles.searchIcon} />
          <input
            ref={searchRef}
            className={styles.searchInput}
            type="search"
            dir={q ? 'auto' : undefined}
            placeholder={t('board.search')}
            aria-label={t('board.search')}
            value={q}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onSearch('');
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          <span className={styles.kbd} aria-hidden="true">
            /
          </span>
        </div>
        <Button className={styles.filterBtn} aria-expanded={showFilters} aria-controls="board-filters" onClick={() => setShowFilters((v) => !v)}>
          <IconFilter size={14} /> {filterCount ? t('board.filterCount', { count: filterCount }) : t('board.filter')}
        </Button>
        <div id="board-filters" role="group" className={`${styles.filters} ${showFilters ? styles.filtersOpen : ''}`} aria-label={t('board.filters')}>
          <IconFilter size={14} style={{ color: 'var(--ink-3)' }} aria-hidden="true" />
          <label className="visually-hidden" htmlFor="f-person">
            {t('board.byPerson')}
          </label>
          <select id="f-person" className={styles.select} value={filters.person} onChange={(e) => setParams({ person: e.target.value })}>
            <option value="">{t('board.anyone')}</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <label className="visually-hidden" htmlFor="f-label">
            {t('board.byLabel')}
          </label>
          <select id="f-label" className={styles.select} value={filters.label} onChange={(e) => setParams({ label: e.target.value })}>
            <option value="">{t('board.anyLabel')}</option>
            {labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <label className="visually-hidden" htmlFor="f-priority">
            {t('board.byPriority')}
          </label>
          <select id="f-priority" className={styles.select} value={filters.priority} onChange={(e) => setParams({ priority: e.target.value as Priority | '' })}>
            <option value="">{t('board.anyPriority')}</option>
            {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => (
              <option key={p} value={p}>
                {t(`priority.${p}`)}
              </option>
            ))}
          </select>
          <label className="visually-hidden" htmlFor="f-due">
            {t('board.byDue')}
          </label>
          <select id="f-due" className={styles.select} value={filters.due} onChange={(e) => setParams({ due: e.target.value as Due })}>
            <option value="any">{t('board.due.any')}</option>
            <option value="overdue">{t('board.due.overdue')}</option>
            <option value="today">{t('board.due.today')}</option>
            <option value="week">{t('board.due.week')}</option>
            <option value="none">{t('board.due.none')}</option>
          </select>
          {filtersActive || q ? (
            <Button
              variant="ghost"
              size="small"
              onClick={() => {
                setQ('');
                setParams({ q: '', person: '', label: '', priority: '', due: 'any' });
              }}
            >
              {t('board.clear')}
            </Button>
          ) : null}
        </div>
        <div className={styles.presence} aria-live="polite">
          {otherPeople.length > 0 ? (
            <>
              <span className="visually-hidden">{t('board.alsoHere')}</span>
              <span style={{ display: 'inline-flex' }} aria-hidden="true">
                {otherPeople.slice(0, 4).map((p) => (
                  <Avatar key={p.userId} name={p.name} color={p.color} />
                ))}
              </span>
              <span>{t('board.here', { names: list(otherPeople.map((p) => p.name)) })}</span>
            </>
          ) : null}
        </div>
        {connection !== 'live' ? (
          <span className={styles.live} role="status">
            <span className={styles.dot} aria-hidden="true" />
            {t(connection === 'connecting' ? 'board.connecting' : 'board.reconnecting')}
          </span>
        ) : live ? (
          <span className={styles.live}>
            <span className={`${styles.dot} ${styles.dotLive}`} aria-hidden="true" />
            {t('board.live')}
          </span>
        ) : null}
      </div>
    </header>
  );
}
