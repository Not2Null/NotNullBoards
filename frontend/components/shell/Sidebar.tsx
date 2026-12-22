'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { create, describeError } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { useUi } from '@/lib/ui-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { Avatar } from '@/components/ui/Avatar';
import { IconChevronDown, IconChevronRight, IconPlus, IconSidebar } from '@/components/ui/icons';
import type { BoardSummary, WorkspaceRef } from '@/lib/types';
import styles from './Sidebar.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { LanguageMenu } from '@/components/i18n/LanguageSwitch';

export function Sidebar() {
  const collapsed = useUi((s) => s.collapsed);
  const setCollapsed = useUi((s) => s.setCollapsed);
  const drawer = useUi((s) => s.drawer);
  const setDrawer = useUi((s) => s.setDrawer);
  const workspaces = useSession((s) => s.workspaces);
  const user = useSession((s) => s.user);
  const pathname = usePathname();
  const activeWs = pathname.match(/^\/w\/([^/]+)/)?.[1] ?? null;
  const [newWsOpen, setNewWsOpen] = useState(false);
  const { t } = useT();
  const scroll = useRef<HTMLDivElement>(null);

  // close the phone drawer when the route changes
  useEffect(() => setDrawer(false), [pathname, setDrawer]);

  if (collapsed) {
    return (
      <aside className={styles.aside} aria-label={t('nav.workspaces')} data-open={drawer}>
        <div className={styles.head} style={{ justifyContent: 'center', padding: 0 }}>
          <Button variant="ghost" size="small" icon aria-label={t('nav.expand')} aria-expanded={false} onClick={() => setCollapsed(false)}>
            <IconSidebar />
          </Button>
        </div>
        <nav className={styles.rail} aria-label={t('nav.workspaces')}>
          {workspaces.map((w) => (
            <Link key={w.id} href={`/w/${w.id}`} className={styles.railBtn} aria-current={activeWs === w.id ? 'page' : undefined} title={w.name} aria-label={w.name}>
              {w.name.slice(0, 1).toUpperCase()}
            </Link>
          ))}
        </nav>
        <div className={styles.foot} style={{ justifyItems: 'center' }}>
          <Link href="/account" className={styles.account} aria-label={t('nav.account')} aria-current={pathname === '/account' ? 'page' : undefined} style={{ padding: 0 }}>
            {user ? <Avatar name={user.name} color={user.color} size="lg" /> : null}
          </Link>
        </div>
      </aside>
    );
  }

  return (
    <>
      {drawer ? <div className={styles.scrim} onClick={() => setDrawer(false)} aria-hidden="true" /> : null}
      <aside className={styles.aside} aria-label={t('nav.workspacesAndBoards')} data-open={drawer} id="sidebar">
        <div className={styles.head}>
          <Link href="/" className={styles.brand} aria-label={t('nav.home')}>
            Tickln
          </Link>
          <Button variant="ghost" size="small" icon aria-label={t('nav.collapse')} aria-expanded={true} aria-controls="sidebar" onClick={() => setCollapsed(true)}>
            <IconSidebar />
          </Button>
        </div>
        <div className={styles.scroll} ref={scroll}>
          <div className={styles.label}>{t('nav.workspaces')}</div>
          {workspaces.length === 0 ? (
            <p style={{ padding: '4px 8px', color: 'var(--ink-3)', fontSize: 'var(--fs-sm)' }}>{t('nav.noWorkspaces')}</p>
          ) : null}
          {workspaces.map((w) => (
            <WorkspaceGroup key={w.id} ws={w} active={activeWs === w.id} pathname={pathname} />
          ))}
          <button type="button" className={styles.quiet} onClick={() => setNewWsOpen(true)}>
            <IconPlus size={14} /> {t('nav.newWorkspace')}
          </button>
        </div>
        <div className={styles.foot}>
          <Link href="/account" className={styles.account} aria-current={pathname === '/account' ? 'page' : undefined}>
            {user ? <Avatar name={user.name} color={user.color} /> : null}
            <span style={{ overflow: 'hidden', whiteSpace: 'nowrap' }}><bdi className="cut">{user?.name ?? t('nav.account')}</bdi></span>
          </Link>
          <LanguageMenu />
        </div>
      </aside>
      <NewWorkspaceDialog open={newWsOpen} onClose={() => setNewWsOpen(false)} />
    </>
  );
}

function WorkspaceGroup({ ws, active, pathname }: { ws: WorkspaceRef; active: boolean; pathname: string }) {
  const [open, setOpen] = useState(active);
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
        <span className={styles.name}><bdi className="cut">{ws.name}</bdi></span>
      </button>
      {open ? (
        <div>
          {entry?.loading && !entry.data ? <p style={{ marginBlock: 4, marginInlineStart: 24, marginInlineEnd: 0, fontSize: 'var(--fs-xs)', color: 'var(--ink-3)' }}>{t('nav.loadingBoards')}</p> : null}
          {entry?.error && !entry.data ? (
            <p style={{ marginBlock: 4, marginInlineStart: 24, marginInlineEnd: 0, fontSize: 'var(--fs-xs)', color: 'var(--danger)' }} role="alert">
              {entry.error}{' '}
              <button type="button" onClick={() => void load(ws.id)} style={{ textDecoration: 'underline', background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0, font: 'inherit' }}>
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
                    <span className={styles.linkText}><bdi className="cut">{b.name}</bdi></span>
                  </Link>
                </li>
              );
            })}
            {entry?.data && boards.length === 0 ? <li className={styles.quiet} style={{ cursor: 'default', fontSize: 'var(--fs-xs)' }}>{t('nav.noBoards')}</li> : null}
          </ul>
          <div style={{ marginBlockEnd: 'var(--s-2)', marginInlineStart: 'var(--s-4)' }}>
            {canEdit ? (
              <button type="button" className={styles.quiet} onClick={() => setNewBoard(true)}>
                <IconPlus size={14} /> {t('nav.newBoard')}
              </button>
            ) : null}
            <Link href={`/w/${ws.id}/settings`} className={styles.quiet} style={{ textDecoration: 'none' }}>
              {t('nav.settings')}
            </Link>
          </div>
          <NewBoardDialog open={newBoard} onClose={() => setNewBoard(false)} workspaceId={ws.id} />
        </div>
      ) : null}
    </div>
  );
}

function NewWorkspaceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('workspace.nameMissing'));
      return;
    }
    setBusy(true);
    try {
      const r = await create<{ workspace: { id: string; name: string } }>('/workspaces', { name: name.trim() });
      await useSession.getState().refreshWorkspaces();
      setName('');
      onClose();
      router.push(`/w/${r.workspace.id}`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('nav.newWorkspace')} initialFocus={field}>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField ref={field} label={t('nav.workspaceNameField')} value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder={t('nav.workspaceNamePlaceholder')} autoComplete="off" maxLength={80} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t('workspace.create')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function NewBoardDialog({ open, onClose, workspaceId }: { open: boolean; onClose: () => void; workspaceId: string }) {
  const { t } = useT();
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useWorkspaces((s) => s.load);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('board.nameMissing'));
      return;
    }
    setBusy(true);
    try {
      const r = await create<{ board: BoardSummary }>(`/workspaces/${workspaceId}/boards`, { name: name.trim() });
      await load(workspaceId);
      setName('');
      onClose();
      router.push(`/w/${workspaceId}/b/${r.board.id}`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('nav.newBoard')}>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label={t('board.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder={t('nav.boardNamePlaceholder')} maxLength={80} autoFocus />
        <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>{t('nav.newBoardHint')}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t('workspace.createBoard')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

