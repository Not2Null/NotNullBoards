'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, create, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';
import { formatDayLong } from '@/lib/format';
import type { BoardSummary, Label, LabelColour, Member, OpenInvite, Role } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { LabelChip } from '@/components/ui/LabelChip';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import styles from './workspace.module.css';

const COLOURS: LabelColour[] = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'grey'];
const ROLES: Role[] = ['owner', 'admin', 'member', 'viewer'];
const ROLE_TEXT: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer (read only)' };

export function WorkspaceSettings({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const role = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const userId = useSession((s) => s.user?.id ?? null);
  const entry = useWorkspaces((s) => s.byId[workspaceId]);
  const load = useWorkspaces((s) => s.load);
  const known = useSession((s) => s.workspaces.some((w) => w.id === workspaceId));
  const sessionStatus = useSession((s) => s.status);

  useEffect(() => {
    if (sessionStatus === 'authed' && known) void load(workspaceId);
  }, [sessionStatus, known, load, workspaceId]);

  if (sessionStatus === 'authed' && !known) {
    return (
      <div className={styles.page}>
        <EmptyState title="Workspace not found" action={<Button onClick={() => router.push('/start')}>Go to your workspaces</Button>}>
          You may no longer be a member of it.
        </EmptyState>
      </div>
    );
  }
  if (!entry?.data) {
    return entry?.error ? (
      <div className={styles.page}>
        <ErrorState message={entry.error} onRetry={() => void load(workspaceId)} />
      </div>
    ) : (
      <div className={styles.page}>
        <Skeleton rows={5} label="Loading workspace settings" />
      </div>
    );
  }

  const data = entry.data;
  const isOwner = role === 'owner';
  const canManage = role === 'owner' || role === 'admin';

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href={`/w/${workspaceId}`} style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-3)' }}>
          Back to boards
        </Link>
        <h1 className={styles.h1}>{data.workspace.name}</h1>
        <p className={styles.sub}>Settings for everyone in this workspace.</p>
      </div>

      <NameSection workspaceId={workspaceId} name={data.workspace.name} canManage={canManage} />

      <MembersSection workspaceId={workspaceId} members={data.members} role={role} isOwner={isOwner} userId={userId} />

      {canManage ? <InviteSection workspaceId={workspaceId} isOwner={isOwner} members={data.members} /> : null}

      <LabelsSection workspaceId={workspaceId} labels={data.labels} canManage={canManage} />

      {canManage ? <ArchivedBoards workspaceId={workspaceId} boards={data.boards.filter((b) => b.archived)} /> : null}

      {role !== 'owner' ? <LeaveSection workspaceId={workspaceId} userId={userId} /> : null}
    </div>
  );
}

function NameSection({ workspaceId, name, canManage }: { workspaceId: string; name: string; canManage: boolean }) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seenName, setSeenName] = useState(name);
  if (name !== seenName) {
    setSeenName(name);
    setValue(name);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim()) {
      setError('Give the workspace a name.');
      return;
    }
    setBusy(true);
    try {
      await api(`/workspaces/${workspaceId}`, { method: 'PATCH', body: { name: value.trim() }, mutationId: newId() });
      await useSession.getState().refreshWorkspaces();
      await useWorkspaces.getState().load(workspaceId);
      toast('Workspace name saved.');
      setError(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.section} aria-labelledby="ws-name-h">
      <h2 id="ws-name-h" className={styles.h2}>
        Name
      </h2>
      {canManage ? (
        <form onSubmit={submit} noValidate style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <TextField label="Workspace name" value={value} onChange={(e) => setValue(e.target.value)} error={error} maxLength={80} style={{ flex: '1 1 260px' }} />
          <Button type="submit" busy={busy} disabled={value.trim() === name}>
            Save name
          </Button>
        </form>
      ) : (
        <p className={styles.hint}>Only owners and admins can rename the workspace.</p>
      )}
    </section>
  );
}

function MembersSection({ workspaceId, members, role, isOwner, userId }: { workspaceId: string; members: Member[]; role: Role | undefined; isOwner: boolean; userId: string | null }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function setMemberRole(m: Member, next: Role) {
    setBusyId(m.userId);
    setError(null);
    try {
      await api(`/workspaces/${workspaceId}/members/${m.userId}`, { method: 'PATCH', body: { role: next }, mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(m: Member) {
    setBusyId(m.userId);
    setError(null);
    try {
      await api(`/workspaces/${workspaceId}/members/${m.userId}`, { method: 'DELETE', mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
      toast(`${m.name.replace(/^Sample:\s*/, '')} was removed from the workspace.`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusyId(null);
      setConfirm(null);
    }
  }

  return (
    <section className={styles.section} aria-labelledby="members-h">
      <h2 id="members-h" className={styles.h2}>
        People · {members.length}
      </h2>
      <p className={styles.hint}>Owners manage everything. Admins invite people and manage members. Members edit boards. Viewers read only.</p>
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          {error}
        </p>
      ) : null}
      <div style={{ overflowX: 'auto' }}>
        <table className={styles.table}>
          <caption className="visually-hidden">Members of this workspace</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const self = m.userId === userId;
              const canChange = isOwner && !self;
              const canRemove = !self && (isOwner || (role === 'admin' && m.role !== 'owner' && m.role !== 'admin'));
              return (
                <tr key={m.userId}>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Avatar name={m.name} color={m.color} size="lg" />
                      <span>
                        {m.name.replace(/^Sample:\s*/, '')}
                        {self ? <span style={{ color: 'var(--ink-3)' }}> (you)</span> : null}
                      </span>
                    </span>
                  </td>
                  <td>
                    {canChange ? (
                      <>
                        <label className="visually-hidden" htmlFor={`role-${m.userId}`}>
                          Role for {m.name}
                        </label>
                        <select id={`role-${m.userId}`} className={styles.code} style={{ fontFamily: 'inherit', fontSize: 'var(--fs-sm)', padding: '0 8px', minHeight: 32 }} value={m.role} disabled={busyId === m.userId} onChange={(e) => void setMemberRole(m, e.target.value as Role)}>
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_TEXT[r]}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : (
                      ROLE_TEXT[m.role]
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {canRemove ? (
                      <Button variant="ghost" size="small" onClick={() => setConfirm(m)}>
                        Remove
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={`Remove ${confirm?.name.replace(/^Sample:\s*/, '') ?? 'member'}?`}>
        <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
          <p style={{ color: 'var(--ink-2)' }}>They lose access to this workspace and its boards straight away. Their past comments stay on the tasks.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="danger" busy={!!confirm && busyId === confirm.userId} onClick={() => confirm && void remove(confirm)}>
              Remove from workspace
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}

function InviteSection({ workspaceId, isOwner, members }: { workspaceId: string; isOwner: boolean; members: Member[] }) {
  const [role, setRole] = useState<Role>('member');
  const [link, setLink] = useState<{ id: string; url: string; expires: string } | null>(null);
  const [open, setOpen] = useState<OpenInvite[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // Read again when the members change: removing or demoting somebody withdraws links.
  const refresh = useCallback(
    () =>
      api<{ invites: OpenInvite[] }>(`/workspaces/${workspaceId}/invites`).then(
        (r) => {
          setOpen(r.invites);
          setListError(null);
        },
        (err) => setListError(describeError(err)),
      ),
    [workspaceId],
  );
  useEffect(() => void refresh(), [refresh, members]);

  async function withdraw(invite: OpenInvite) {
    try {
      await api(`/workspaces/${workspaceId}/invites/${invite.id}`, { method: 'DELETE', mutationId: newId() });
      toast('The link no longer works.');
    } catch (err) {
      toast(`Couldn't withdraw that link. ${describeError(err)}`, { tone: 'error' });
    }
    await refresh();
  }

  async function createLink() {
    setBusy(true);
    setError(null);
    try {
      const { invite } = await create<{ invite: OpenInvite & { token: string } }>(`/workspaces/${workspaceId}/invites`, { role });
      setLink({ id: invite.id, url: `${window.location.origin}/invite/${invite.token}`, expires: invite.expiresAt });
      await refresh();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast('Link copied.');
    } catch {
      field.current?.select();
      toast('Select the link and copy it.', { ttlMs: 7000 });
    }
  }

  return (
    <section className={styles.section} aria-labelledby="invite-h">
      <h2 id="invite-h" className={styles.h2}>
        Invite people
      </h2>
      <p className={styles.hint}>Anyone with the link can join with the role you choose. The link works for 7 days.</p>
      <div style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <SelectField label="Role for the new person" value={role} onChange={(e) => setRole(e.target.value as Role)} style={{ minWidth: 200 }}>
          {ROLES.filter((r) => r !== 'owner' && (r !== 'admin' || isOwner)).map((r) => (
            <option key={r} value={r}>
              {ROLE_TEXT[r]}
            </option>
          ))}
        </SelectField>
        <Button variant="primary" busy={busy} onClick={createLink}>
          Create invite link
        </Button>
      </div>
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          {error}
        </p>
      ) : null}
      {link && (!open || open.some((i) => i.id === link.id)) ? (
        <div style={{ display: 'grid', gap: 'var(--s-2)' }}>
          <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap' }}>
            <input ref={field} readOnly value={link.url} aria-label="Invite link" className={styles.code} style={{ flex: '1 1 320px', minHeight: 36, fontSize: 'var(--fs-sm)' }} onFocus={(e) => e.currentTarget.select()} />
            <Button onClick={copy}>Copy link</Button>
          </div>
          <p className={styles.hint}>Expires {new Date(link.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}. Until then, anyone who has the link can join. Copy it now: it isn&rsquo;t shown again.</p>
        </div>
      ) : null}
      {listError ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          The open links didn&rsquo;t load. {listError}
        </p>
      ) : null}
      {open ? (
        <div className={styles.stack}>
          <h3 id="open-links-h" style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, margin: 0 }}>
            Open links · {open.length}
          </h3>
          {open.length === 0 ? <p className={styles.hint}>No link is open. Nobody can join until you create one.</p> : null}
          <ul aria-labelledby="open-links-h" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-2)' }}>
            {open.map((i) => {
              const by = members.find((m) => m.userId === i.createdBy)?.name ?? 'a former member';
              return (
                <li key={i.id} style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 'var(--fs-sm)' }}>
                  <span>
                    {ROLE_TEXT[i.role]} <span style={{ color: 'var(--ink-3)' }}>· made by {by} · until {formatDayLong(i.expiresAt.slice(0, 10))}</span>
                  </span>
                  <Button size="small" aria-label={`Withdraw the ${i.role} link made by ${by}`} onClick={() => void withdraw(i)}>
                    Withdraw
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function LabelsSection({ workspaceId, labels, canManage }: { workspaceId: string; labels: Label[]; canManage: boolean }) {
  const [name, setName] = useState('');
  const [colour, setColour] = useState<LabelColour>('blue');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the label a name.');
      return;
    }
    setBusy(true);
    try {
      await create(`/workspaces/${workspaceId}/labels`, { name: name.trim(), color: colour });
      await useWorkspaces.getState().load(workspaceId);
      setName('');
      setError(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function patch(l: Label, body: Partial<Label>) {
    try {
      await api(`/workspaces/${workspaceId}/labels/${l.id}`, { method: 'PATCH', body, mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
    } catch (err) {
      toast(`Couldn't change that label. ${describeError(err)}`, { tone: 'error' });
    }
  }

  async function remove(l: Label) {
    try {
      await api(`/workspaces/${workspaceId}/labels/${l.id}`, { method: 'DELETE', mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
      toast(`Deleted the label “${l.name}”. It is removed from every task.`);
    } catch (err) {
      toast(`Couldn't delete that label. ${describeError(err)}`, { tone: 'error' });
    }
  }

  return (
    <section className={styles.section} aria-labelledby="labels-h">
      <h2 id="labels-h" className={styles.h2}>
        Labels · {labels.length}
      </h2>
      <p className={styles.hint}>Labels are shared by every board in the workspace. Each one shows its name and its colour.</p>
      {labels.length === 0 ? <p className={styles.hint}>No labels yet.</p> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-2)' }}>
        {labels.map((l) => (
          <li key={l.id} style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'center', flexWrap: 'wrap' }}>
            <LabelChip name={l.name} colour={l.color} />
            {canManage ? (
              <>
                <label className="visually-hidden" htmlFor={`lname-${l.id}`}>
                  Name of label {l.name}
                </label>
                <input
                  id={`lname-${l.id}`}
                  defaultValue={l.name}
                  maxLength={40}
                  className={styles.code}
                  style={{ fontFamily: 'inherit', fontSize: 'var(--fs-sm)', minHeight: 32, flex: '1 1 160px' }}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && v !== l.name) void patch(l, { name: v });
                    else e.target.value = l.name;
                  }}
                />
                <label className="visually-hidden" htmlFor={`lcol-${l.id}`}>
                  Colour of label {l.name}
                </label>
                <select id={`lcol-${l.id}`} value={l.color} onChange={(e) => void patch(l, { color: e.target.value as LabelColour })} className={styles.code} style={{ fontFamily: 'inherit', fontSize: 'var(--fs-sm)', minHeight: 32 }}>
                  {COLOURS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <Button variant="ghost" size="small" onClick={() => void remove(l)}>
                  Delete
                </Button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <form onSubmit={add} noValidate style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <TextField label="New label" value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={40} placeholder="Customer, Bug, Blocked…" style={{ flex: '1 1 200px' }} />
          <SelectField label="Colour" value={colour} onChange={(e) => setColour(e.target.value as LabelColour)} style={{ minWidth: 120 }}>
            {COLOURS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          <Button type="submit" busy={busy}>
            Add label
          </Button>
        </form>
      ) : null}
    </section>
  );
}

function ArchivedBoards({ workspaceId, boards }: { workspaceId: string; boards: BoardSummary[] }) {
  return (
    <section className={styles.section} aria-labelledby="arch-boards-h">
      <h2 id="arch-boards-h" className={styles.h2}>
        Archived boards · {boards.length}
      </h2>
      {boards.length === 0 ? <p className={styles.hint}>No archived boards. Boards you archive from a board&rsquo;s menu appear here.</p> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-2)' }}>
        {boards.map((b) => (
          <li key={b.id} style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span>{b.name}</span>
            <Button
              size="small"
              onClick={async () => {
                try {
                  await api(`/boards/${b.id}`, { method: 'PATCH', body: { archived: false }, mutationId: newId() });
                  await useWorkspaces.getState().load(workspaceId);
                  toast(`Restored “${b.name}”.`);
                } catch (err) {
                  toast(`Couldn't restore that board. ${describeError(err)}`, { tone: 'error' });
                }
              }}
            >
              Restore
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LeaveSection({ workspaceId, userId }: { workspaceId: string; userId: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className={styles.section} aria-labelledby="leave-h">
      <h2 id="leave-h" className={styles.h2}>
        Leave workspace
      </h2>
      <p className={styles.hint}>You will lose access to its boards. An owner can add you back.</p>
      <div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          Leave this workspace
        </Button>
      </div>
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          {error}
        </p>
      ) : null}
      <Dialog open={open} onClose={() => setOpen(false)} title="Leave this workspace?">
        <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
          <p style={{ color: 'var(--ink-2)' }}>You will lose access straight away.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
            <Button onClick={() => setOpen(false)}>Stay</Button>
            <Button
              variant="danger"
              busy={busy}
              onClick={async () => {
                if (!userId) return;
                setBusy(true);
                try {
                  await api(`/workspaces/${workspaceId}/members/${userId}`, { method: 'DELETE', mutationId: newId() });
                  await useSession.getState().refreshWorkspaces();
                  router.replace('/start');
                } catch (err) {
                  setError(describeError(err));
                  setOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Leave workspace
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
