'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { boardStore, useBoard } from '@/lib/board-store';
import { realtime } from '@/lib/realtime';
import { useConnection } from '@/lib/connection-store';
import { updateUrl, useLiveSearchParams } from '@/lib/url-filters';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import type { List } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { IconClose, IconDots, IconPlus, IconSearch } from '@/components/ui/icons';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/Menu';
import { MenuButton } from '@/components/shell/MenuButton';
import { useT } from '@/components/i18n/LocaleProvider';
import { Faces } from './Faces';
import { FilterButton, FilterChips, type FilterData } from './Filters';
import { ListNav } from './ListNav';
import { useIsPhone } from './use-phone';
import styles from './board.module.css';

export type BoardView = 'board' | 'list' | 'archive';

type Props = FilterData & {
  workspaceId: string;
  boardId: string;
  view: BoardView;
  canEdit: boolean;
  isAdmin: boolean;
  readOnly: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  lists: List[];
  counts: Record<string, number>;
  currentList: string | null;
  onPickList: (listId: string) => void;
  onNewTask: () => void;
  onInvite: () => void;
  onArchiveBoard: () => void;
  onRenameBoard: () => void;
  onShortcuts: () => void;
};

export function BoardHeader(props: Props) {
  const { workspaceId, boardId, view, canEdit, isAdmin, readOnly, filters, members, labels, me, matching, searchRef, lists, counts, currentList, onPickList } = props;
  const { onNewTask, onInvite, onArchiveBoard, onRenameBoard, onShortcuts } = props;
  const { t, list } = useT();
  const router = useRouter();
  const phone = useIsPhone();
  const boardName = useBoard((s) => s.board?.name ?? '');
  const presence = useBoard((s) => s.presence);
  const live = useBoard((s) => s.live);
  const connection = useConnection((s) => s.state);
  const workspaceName = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.name) ?? '';
  const renamed = useWorkspaces((s) => s.byId[workspaceId]?.data?.workspace.name);
  const sp = useLiveSearchParams();
  const qs = sp.size ? `?${sp.toString()}` : '';
  const base = `/w/${workspaceId}/b/${boardId}`;
  const data: FilterData = { filters, members, labels, me, matching };

  // "Here" names the other people on the board, not the viewer.
  const here = presence.filter((id) => id !== me).flatMap((id) => members.find((m) => m.userId === id)?.name ?? []);

  // The search lives in the URL. Typing uses replaceState so each key doesn't add history or refetch.
  const [q, setQ] = useState(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (filters.q !== seenQ) {
    setSeenQ(filters.q);
    // While typing, the address holds the text without its leading spaces: don't take them away under the fingers.
    if (q.trimStart() !== filters.q) setQ(filters.q);
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  function onSearch(value: string) {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => updateUrl({ q: value.trimStart() }), 180);
  }

  // On a phone the field is behind a button, and stays while there is something in it.
  const [searching, setSearching] = useState(false);
  const searchShown = view !== 'archive' && (!phone || searching || q !== '');

  const offline = connection === 'reconnecting';
  const status = offline ? null : connection === 'connecting' ? t('board.connecting') : live ? t('board.live') : null;
  const liveMark = status ? (
    <span className={styles.live}>
      <span className={`${styles.dot} ${live ? styles.dotLive : ''}`} aria-hidden="true" />
      <span className={styles.liveWord}>{status}</span>
    </span>
  ) : null;

  const searchField = (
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
        autoFocus={phone && searching}
        onChange={(e) => onSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          onSearch('');
          setSearching(false);
          e.currentTarget.blur();
        }}
      />
      {phone ? (
        <button
          type="button"
          className={styles.searchClear}
          aria-label={t('common.close')}
          onClick={() => {
            onSearch('');
            setSearching(false);
          }}
        >
          <IconClose size={14} />
        </button>
      ) : (
        <kbd className={styles.kbd} aria-hidden="true">
          /
        </kbd>
      )}
    </div>
  );

  const views = (
    <nav className={styles.views} aria-label={t('board.views')}>
      <Link href={`${base}${qs}`} className={styles.view} aria-current={view === 'board' ? 'page' : undefined}>
        {t('board.tabBoard')}
      </Link>
      <Link href={`${base}/list${qs}`} className={styles.view} aria-current={view === 'list' ? 'page' : undefined}>
        {t('board.tabList')}
      </Link>
    </nav>
  );

  const menu = (
    <Menu label={t('board.options')} trigger={<IconDots />} triggerClassName={styles.more}>
      {phone ? (
        <>
          <MenuItem checked={view === 'board'} onSelect={() => router.push(`${base}${qs}`)}>
            {t('board.tabBoard')}
          </MenuItem>
          <MenuItem checked={view === 'list'} onSelect={() => router.push(`${base}/list${qs}`)}>
            {t('board.tabList')}
          </MenuItem>
          <MenuSeparator />
          {isAdmin ? <MenuItem onSelect={onInvite}>{t('board.invite')}</MenuItem> : null}
        </>
      ) : null}
      <MenuItem onSelect={() => router.push(`${base}/archive${qs}`)}>{t('board.tabArchive')}</MenuItem>
      {canEdit ? <MenuItem onSelect={onRenameBoard}>{t('board.rename')}</MenuItem> : null}
      {phone ? null : <MenuItem onSelect={onShortcuts}>{t('shortcuts.title')}</MenuItem>}
      {isAdmin ? (
        <>
          <MenuSeparator />
          <MenuItem danger onSelect={onArchiveBoard}>
            {t('board.archive')}
          </MenuItem>
        </>
      ) : null}
    </Menu>
  );

  const title = (
    <h1 className={styles.title}>
      <bdi className="cut">{boardName || t('board.board')}</bdi>
    </h1>
  );
  const readOnlyTag = readOnly ? <span className={styles.readOnly}>{t('board.readOnly')}</span> : null;

  return (
    <header className={styles.header}>
      <div className={styles.titleRow}>
        {phone ? (
          <>
            <MenuButton />
            <div className={styles.names}>
              {title}
              {readOnlyTag}
            </div>
            {liveMark}
            {view !== 'archive' ? (
              <IconButton label={t('board.search')} aria-expanded={searchShown} onClick={() => setSearching(true)}>
                <IconSearch />
              </IconButton>
            ) : null}
            {menu}
          </>
        ) : (
          <>
            <div className={styles.names}>
              <Link href={`/w/${workspaceId}`} className={styles.ws}>
                <bdi className="cut">{renamed ?? workspaceName}</bdi>
              </Link>
              <span className={styles.sep} aria-hidden="true">
                /
              </span>
              {title}
              {readOnlyTag}
            </div>
            {liveMark}
            <Faces members={members} here={presence} me={me} />
            {isAdmin ? <Button onClick={onInvite}>{t('board.invite')}</Button> : null}
            {menu}
          </>
        )}
      </div>

      {phone ? (
        <>
          {searchShown ? <div className={styles.searchRow}>{searchField}</div> : null}
          <div className={styles.phoneRow}>
            {view === 'board' ? (
              <ListNav lists={lists} counts={counts} current={currentList} onPick={onPickList} canEdit={canEdit} />
            ) : (
              <>
                {views}
                <span className={styles.spacer} />
              </>
            )}
            {view !== 'archive' ? <FilterButton {...data} /> : null}
          </div>
        </>
      ) : (
        <div className={styles.toolsRow}>
          {views}
          {view === 'archive' ? (
            <h2 className={styles.viewName}>{t('board.tabArchive')}</h2>
          ) : (
            <>
              {searchField}
              <button type="button" className={`${styles.tool} ${filters.person && filters.person === me ? styles.toolOn : ''}`} aria-pressed={!!filters.person && filters.person === me} onClick={() => updateUrl({ person: filters.person === me ? '' : (me ?? '') })}>
                {t('board.mine')}
              </button>
              <FilterButton {...data} />
            </>
          )}
          <span className={styles.spacer} />
          {canEdit && lists.length > 0 && view !== 'archive' ? (
            <Button variant="primary" onClick={onNewTask}>
              <IconPlus size={14} /> {t('board.addTask')}
            </Button>
          ) : null}
        </div>
      )}

      {view !== 'archive' ? <FilterChips filters={filters} members={members} labels={labels} me={me} /> : null}
      {offline ? (
        <p className={styles.offline} role="status">
          {t('board.offline')}
        </p>
      ) : connection === 'blocked' ? (
        <div className={styles.offline} role="status">
          <span>{t('board.blocked')}</span>
          <Button
            size="small"
            onClick={() => {
              realtime.reconnect();
              void boardStore.getState().refresh();
            }}
          >
            {t('common.tryAgain')}
          </Button>
        </div>
      ) : null}
      <div className="visually-hidden" aria-live="polite">
        {here.length ? t('board.here', { names: list(here) }) : ''}
      </div>
    </header>
  );
}
