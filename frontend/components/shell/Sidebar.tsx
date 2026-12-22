'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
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
  const scroll = useRef<HTMLDivElement>(null);

  // close the phone drawer when the route changes
  useEffect(() => setDrawer(false), [pathname, setDrawer]);

  if (collapsed) {
    return (
      <aside className={styles.aside} aria-label="Workspaces" data-open={drawer}>
        <div className={styles.head} style={{ justifyContent: 'center', padding: 0 }}>
          <Button variant="ghost" size="small" icon aria-label="Expand sidebar" aria-expanded={false} onClick={() => setCollapsed(false)}>
            <IconSidebar />
          </Button>
        </div>
        <nav className={styles.rail} aria-label="Workspaces">
          {workspaces.map((w) => (
            <Link key={w.id} href={`/w/${w.id}`} className={styles.railBtn} aria-current={activeWs === w.id ? 'page' : undefined} title={w.name} aria-label={w.name}>
              {w.name.slice(0, 1).toUpperCase()}
            </Link>
          ))}
        </nav>
        <div className={styles.foot} style={{ justifyItems: 'center' }}>
          <Link href="/account" className={styles.account} aria-label="Account" aria-current={pathname === '/account' ? 'page' : undefined} style={{ padding: 0 }}>
            {user ? <Avatar name={user.name} color={user.color} size="lg" /> : null}
          </Link>
        </div>
      </aside>
    );
  }

  return (
    <>
      {drawer ? <div className={styles.scrim} onClick={() => setDrawer(false)} aria-hidden="true" /> : null}
      <aside className={styles.aside} aria-label="Workspaces and boards" data-open={drawer} id="sidebar">
        <div className={styles.head}>
          <Link href="/" className={styles.brand} aria-label="Tickln home">
            Tickln
          </Link>
          <Button variant="ghost" size="small" icon aria-label="Collapse sidebar" aria-expanded={true} aria-controls="sidebar" onClick={() => setCollapsed(true)}>
            <IconSidebar />
          </Button>
        </div>
        <div className={styles.scroll} ref={scroll}>
          <div className={styles.label}>Workspaces</div>
          {workspaces.length === 0 ? (
            <p style={{ padding: '4px 8px', color: 'var(--ink-3)', fontSize: 'var(--fs-sm)' }}>No workspaces yet.</p>
          ) : null}
          {workspaces.map((w) => (
            <WorkspaceGroup key={w.id} ws={w} active={activeWs === w.id} pathname={pathname} />
          ))}
          <button type="button" className={styles.quiet} onClick={() => setNewWsOpen(true)}>
            <IconPlus size={14} /> New workspace
          </button>
        </div>
        <div className={styles.foot}>
          <Link href="/account" className={styles.account} aria-current={pathname === '/account' ? 'page' : undefined}>
            {user ? <Avatar name={user.name} color={user.color} /> : null}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.name ?? 'Account'}</span>
          </Link>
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

  useEffect(() => {
    if (open && !entry) void load(ws.id);
  }, [open, entry, load, ws.id]);

  const boards: BoardSummary[] = (entry?.data?.boards ?? []).filter((b) => !b.archived);
  const canEdit = ws.role !== 'viewer';

  return (
    <div className={styles.group}>
      <button type="button" className={styles.disclosure} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <span className={styles.name}>{ws.name}</span>
      </button>
      {open ? (
        <div>
          {entry?.loading && !entry.data ? <p style={{ margin: '4px 0 4px 24px', fontSize: 'var(--fs-xs)', color: 'var(--ink-3)' }}>Loading boards…</p> : null}
          {entry?.error && !entry.data ? (
            <p style={{ margin: '4px 0 4px 24px', fontSize: 'var(--fs-xs)', color: 'var(--danger)' }} role="alert">
              {entry.error}{' '}
              <button type="button" onClick={() => void load(ws.id)} style={{ textDecoration: 'underline', background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0, font: 'inherit' }}>
                Retry
              </button>
            </p>
          ) : null}
          <ul className={styles.boards} aria-label={`Boards in ${ws.name}`}>
            {boards.map((b) => {
              const href = `/w/${ws.id}/b/${b.id}`;
              const current = pathname.startsWith(href);
              return (
                <li key={b.id}>
                  <Link href={href} className={styles.link} aria-current={current ? 'page' : undefined}>
                    <span className={styles.linkText}>{b.name}</span>
                  </Link>
                </li>
              );
            })}
            {entry?.data && boards.length === 0 ? <li className={styles.quiet} style={{ cursor: 'default', fontSize: 'var(--fs-xs)' }}>No boards yet.</li> : null}
          </ul>
          <div style={{ margin: '0 0 var(--s-2) var(--s-4)' }}>
            {canEdit ? (
              <button type="button" className={styles.quiet} onClick={() => setNewBoard(true)}>
                <IconPlus size={14} /> New board
              </button>
            ) : null}
            <Link href={`/w/${ws.id}/settings`} className={styles.quiet} style={{ textDecoration: 'none' }}>
              Workspace settings
            </Link>
          </div>
          <NewBoardDialog open={newBoard} onClose={() => setNewBoard(false)} workspaceId={ws.id} />
        </div>
      ) : null}
    </div>
  );
}

function NewWorkspaceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the workspace a name.');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ workspace: { id: string; name: string } }>('/workspaces', { method: 'POST', body: { name: name.trim() }, mutationId: newId() });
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
    <Dialog open={open} onClose={onClose} title="New workspace" initialFocus={field}>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField ref={field} label="Name" value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder="Team or company name" autoComplete="off" maxLength={80} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Create workspace
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function NewBoardDialog({ open, onClose, workspaceId }: { open: boolean; onClose: () => void; workspaceId: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useWorkspaces((s) => s.load);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the board a name.');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ board: BoardSummary }>(`/workspaces/${workspaceId}/boards`, { method: 'POST', body: { name: name.trim() }, mutationId: newId() });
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
    <Dialog open={open} onClose={onClose} title="New board">
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label="Board name" value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder="Sprint 14, Launch, Hiring…" maxLength={80} autoFocus />
        <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>A new board starts empty. Add lists from the board, such as “To do”, “Doing” and “Done”.</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Create board
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

