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
import { PRIORITY_LABEL } from './labels';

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
      <span style={{ marginLeft: 6 }}>{label}</span>
    </Link>
  );

  const base = `/w/${workspaceId}/b/${boardId}`;
  const filterCount = [filters.person, filters.label, filters.priority, filters.due !== 'any'].filter(Boolean).length;
  const filtersActive = filterCount > 0;

  return (
    <header className={styles.header}>
      <div className={styles.row}>
        <Button variant="ghost" size="small" icon className={styles.menuBtn} aria-label="Open navigation" onClick={onOpenMenu} aria-controls="sidebar">
          <IconSidebar />
        </Button>
        <div className={styles.crumbs}>
          <Link href={`/w/${workspaceId}`} className={styles.crumb}>
            Workspace
          </Link>
          <span className={styles.sep} aria-hidden="true">
            /
          </span>
          <h1 className={styles.title}>{boardName || 'Board'}</h1>
          {canEdit ? (
            <Menu label="Board options" trigger={<IconDots />} align="start">
              <MenuItem onSelect={onRenameBoard}>Rename board</MenuItem>
              {isAdmin ? (
                <>
                  <MenuSeparator />
                  <MenuItem danger onSelect={onArchiveBoard}>
                    Archive board
                  </MenuItem>
                </>
              ) : null}
            </Menu>
          ) : null}
        </div>
        <nav className={styles.tabs} aria-label="Board views">
          {tab(base, 'Board', IconBoard, view === 'board')}
          {tab(`${base}/list`, 'List', IconList, view === 'list')}
          {tab(`${base}/archive`, 'Archive', IconArchive, view === 'archive')}
        </nav>
        <Button variant="ghost" size="small" className={styles.help} onClick={onShortcuts} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)">
          <IconHelp size={14} />
        </Button>
        {canEdit ? (
          <Button variant="primary" size="small" onClick={onNewTask}>
            <IconPlus size={14} /> New task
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
            placeholder="Search tasks"
            aria-label="Search tasks"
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
          <IconFilter size={14} /> Filter{filterCount ? ` · ${filterCount}` : ''}
        </Button>
        <div id="board-filters" role="group" className={`${styles.filters} ${showFilters ? styles.filtersOpen : ''}`} aria-label="Filters">
          <IconFilter size={14} style={{ color: 'var(--ink-3)' }} aria-hidden="true" />
          <label className="visually-hidden" htmlFor="f-person">
            Filter by person
          </label>
          <select id="f-person" className={styles.select} value={filters.person} onChange={(e) => setParams({ person: e.target.value })}>
            <option value="">Anyone</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <label className="visually-hidden" htmlFor="f-label">
            Filter by label
          </label>
          <select id="f-label" className={styles.select} value={filters.label} onChange={(e) => setParams({ label: e.target.value })}>
            <option value="">Any label</option>
            {labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <label className="visually-hidden" htmlFor="f-priority">
            Filter by priority
          </label>
          <select id="f-priority" className={styles.select} value={filters.priority} onChange={(e) => setParams({ priority: e.target.value as Priority | '' })}>
            <option value="">Any priority</option>
            {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
          <label className="visually-hidden" htmlFor="f-due">
            Filter by due date
          </label>
          <select id="f-due" className={styles.select} value={filters.due} onChange={(e) => setParams({ due: e.target.value as Due })}>
            <option value="any">Any date</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="week">Due in 7 days</option>
            <option value="none">No date</option>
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
              Clear
            </Button>
          ) : null}
        </div>
        <div className={styles.presence} aria-live="polite">
          {otherPeople.length > 0 ? (
            <>
              <span className="visually-hidden">Also here:</span>
              <span style={{ display: 'inline-flex' }} aria-hidden="true">
                {otherPeople.slice(0, 4).map((p) => (
                  <Avatar key={p.userId} name={p.name} color={p.color} />
                ))}
              </span>
              <span>{otherPeople.map((p) => p.name).join(', ')} here</span>
            </>
          ) : null}
        </div>
        {connection !== 'live' ? (
          <span className={styles.live} role="status">
            <span className={styles.dot} aria-hidden="true" />
            {connection === 'connecting' ? 'Connecting…' : 'Offline, reconnecting…'}
          </span>
        ) : live ? (
          <span className={styles.live}>
            <span className={`${styles.dot} ${styles.dotLive}`} aria-hidden="true" />
            Live
          </span>
        ) : null}
      </div>
    </header>
  );
}
