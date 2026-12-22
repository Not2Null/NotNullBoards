'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/session-store';
import { useUi } from '@/lib/ui-store';
import { useUnread } from '@/lib/updates-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Avatar } from '@/components/ui/Avatar';
import { IconBell, IconChevronDown, IconChevronRight, IconClose, IconPlus, IconSidebar, IconTick } from '@/components/ui/icons';
import type { BoardSummary, WorkspaceRef } from '@/lib/types';
import styles from './Sidebar.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { LanguageMenu } from '@/components/i18n/LanguageSwitch';
import { NewBoardInline } from '@/components/workspace/NewBoardInline';
import { usePhone } from './usePhone';

export function Sidebar() {
  const collapsedChoice = useUi((s) => s.collapsed);
  const setCollapsed = useUi((s) => s.setCollapsed);
  const drawer = useUi((s) => s.drawer);
  const setDrawer = useUi((s) => s.setDrawer);
  const workspaces = useSession((s) => s.workspaces);
  const user = useSession((s) => s.user);
  const unread = useUnread((s) => s.unread);
  const pathname = usePathname();
  const phone = usePhone();
  const activeWs = pathname.match(/^\/w\/([^/]+)/)?.[1] ?? null;
  const { t, number } = useT();
  const close = useRef<HTMLButtonElement>(null);
  // On a phone the sidebar is always the whole one: the narrow rail is for wide screens.
  const collapsed = collapsedChoice && !phone;
  const open = drawer && phone;

  // close the phone drawer when the route changes
  useEffect(() => setDrawer(false), [pathname, setDrawer]);

  // While it is open: the focus goes in, Escape closes it, and the focus returns to what opened it.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Visibility changes with the slide, so the button can take the focus a frame later.
    const frame = requestAnimationFrame(() => close.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open, setDrawer]);

  const places = [
    { href: '/tasks', label: t('nav.tasks'), icon: <IconTick />, count: 0 },
    { href: '/updates', label: t('nav.updates'), icon: <IconBell />, count: unread },
  ];
  const shown = (n: number) => (n > 99 ? `${number(99)}+` : number(n));

  if (collapsed) {
    return (
      <aside className={styles.aside} aria-label={t('nav.workspaces')}>
        <div className={styles.head} style={{ justifyContent: 'center', padding: 0 }}>
          <Button variant="ghost" size="small" icon aria-label={t('nav.expand')} aria-expanded={false} onClick={() => setCollapsed(false)}>
            <IconSidebar />
          </Button>
        </div>
        <nav className={styles.rail} aria-label={t('nav.main')}>
          {places.map((p) => (
            <Link key={p.href} href={p.href} className={styles.railBtn} aria-current={pathname === p.href ? 'page' : undefined} title={p.label} aria-label={p.count ? `${p.label}, ${t('nav.unread', { count: p.count })}` : p.label}>
              {p.icon}
              {p.count ? <span className={styles.railDot} aria-hidden="true" /> : null}
            </Link>
          ))}
        </nav>
        <nav className={styles.rail} aria-label={t('nav.workspaces')}>
          {workspaces.map((w) => (
            <Link key={w.id} href={`/w/${w.id}`} className={styles.railBtn} aria-current={activeWs === w.id ? 'page' : undefined} title={w.name} aria-label={w.name}>
              {[...w.name][0]?.toUpperCase()}
            </Link>
          ))}
        </nav>
        <div className={styles.foot} style={{ justifyItems: 'center', gridAutoFlow: 'row' }}>
          <Link href="/account" className={styles.account} aria-label={t('nav.account')} aria-current={pathname === '/account' ? 'page' : undefined} style={{ padding: 0 }}>
            {user ? <Avatar name={user.name} color={user.color} size="lg" /> : null}
          </Link>
        </div>
      </aside>
    );
  }

  return (
    <>
      {open ? <div className={styles.scrim} onClick={() => setDrawer(false)} aria-hidden="true" /> : null}
      <aside className={styles.aside} aria-label={t('nav.workspacesAndBoards')} data-open={open} id="sidebar">
        <div className={styles.head}>
          <Link href="/start" className={styles.brand} aria-label={t('nav.home')}>
            Tickln
          </Link>
          {phone ? (
            <Button ref={close} variant="ghost" icon aria-label={t('nav.closeMenu')} onClick={() => setDrawer(false)}>
              <IconClose />
            </Button>
          ) : (
            <Button variant="ghost" size="small" icon aria-label={t('nav.collapse')} aria-expanded={true} aria-controls="sidebar" onClick={() => setCollapsed(true)}>
              <IconSidebar />
            </Button>
          )}
        </div>
        <div className={styles.scroll}>
          <nav aria-label={t('nav.main')} className={styles.places}>
            {places.map((p) => (
              <Link key={p.href} href={p.href} className={styles.place} aria-current={pathname === p.href ? 'page' : undefined}>
                {p.icon}
                <span className={styles.name}>{p.label}</span>
                {p.count ? (
                  <span className={styles.badge}>
                    <span aria-hidden="true">{shown(p.count)}</span>
                    <span className="visually-hidden">{t('nav.unread', { count: p.count })}</span>
                  </span>
                ) : null}
              </Link>
            ))}
          </nav>
          <h2 className={styles.label}>{t('nav.workspaces')}</h2>
          {workspaces.length === 0 ? <p className={styles.none}>{t('nav.noWorkspaces')}</p> : null}
          {workspaces.map((w) => (
            <WorkspaceGroup key={w.id} ws={w} active={activeWs === w.id} only={workspaces.length === 1} pathname={pathname} />
          ))}
          <Link href="/start?new=1" className={styles.quiet}>
            <IconPlus size={14} /> {t('nav.newWorkspace')}
          </Link>
        </div>
        <div className={styles.foot}>
          <Link href="/account" className={styles.account} aria-current={pathname === '/account' ? 'page' : undefined}>
            {user ? <Avatar name={user.name} color={user.color} /> : null}
            <span style={{ overflow: 'hidden', whiteSpace: 'nowrap' }}>
              <bdi className="cut">{user?.name ?? t('nav.account')}</bdi>
            </span>
          </Link>
          <LanguageMenu />
        </div>
      </aside>
    </>
  );
}

function WorkspaceGroup({ ws, active, only, pathname }: { ws: WorkspaceRef; active: boolean; only: boolean; pathname: string }) {
  const [open, setOpen] = useState(active || only);
  const [seenActive, setSeenActive] = useState(active);
  if (active !== seenActive) {
    setSeenActive(active);
    if (active) setOpen(true);
  }
  const entry = useWorkspaces((s) => s.byId[ws.id]);
  const load = useWorkspaces((s) => s.load);
  const [newBoard, setNewBoard] = useState(false);
  const { t } = useT();

  useEffect(() => {
    if (open && !entry) void load(ws.id);
  }, [open, entry, load, ws.id]);

  const boards: BoardSummary[] = (entry?.data?.boards ?? []).filter((b) => !b.archived);
  const canEdit = ws.role !== 'viewer';

  return (
    <div className={styles.group}>
      <button type="button" className={styles.disclosure} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <span className={styles.name}>
          <bdi className="cut">{ws.name}</bdi>
        </span>
      </button>
      {open ? (
        <div>
          {entry?.loading && !entry.data ? <p className={styles.loading}>{t('nav.loadingBoards')}</p> : null}
          {entry?.error && !entry.data ? (
            <p className={styles.failed} role="alert">
              {entry.error}{' '}
              <button type="button" className={styles.retry} onClick={() => void load(ws.id)}>
                {t('common.retry')}
              </button>
            </p>
          ) : null}
          <ul className={styles.boards} aria-label={t('nav.boardsIn', { name: ws.name })}>
            {boards.map((b) => {
              const href = `/w/${ws.id}/b/${b.id}`;
              const current = pathname.startsWith(href);
              return (
                <li key={b.id}>
                  <Link href={href} className={styles.link} aria-current={current ? 'page' : undefined}>
                    <span className={styles.linkText}>
                      <bdi className="cut">{b.name}</bdi>
                    </span>
                  </Link>
                </li>
              );
            })}
            {entry?.data && boards.length === 0 ? <li className={styles.none}>{t('nav.noBoards')}</li> : null}
            {canEdit ? (
              <li>
                <button type="button" className={styles.quiet} onClick={() => setNewBoard(true)}>
                  <IconPlus size={14} /> {t('nav.newBoard')}
                </button>
              </li>
            ) : null}
            <li>
              <Link href={`/w/${ws.id}/settings`} className={styles.quiet} aria-current={pathname === `/w/${ws.id}/settings` ? 'page' : undefined}>
                {t('nav.settings')}
              </Link>
            </li>
          </ul>
          <Dialog open={newBoard} onClose={() => setNewBoard(false)} title={t('nav.newBoard')}>
            {newBoard ? <NewBoardInline workspaceId={ws.id} onDone={() => setNewBoard(false)} onCancel={() => setNewBoard(false)} /> : null}
          </Dialog>
        </div>
      ) : null}
    </div>
  );
}
