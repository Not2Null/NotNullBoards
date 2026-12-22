'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, create, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';
import type { BoardSummary, Label, LabelColour, Member, OpenInvite, Role } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { LabelChip } from '@/components/ui/LabelChip';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import styles from './workspace.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

const COLOURS: LabelColour[] = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'grey'];
const ROLES: Role[] = ['owner', 'admin', 'member', 'viewer'];

export function WorkspaceSettings({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const { t } = useT();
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
        <EmptyState title={t('workspace.notFound')} action={<Button onClick={() => router.push('/start')}>{t('workspace.go')}</Button>}>
          {t('settings.notMember')}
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
        <Skeleton rows={5} label={t('settings.loading')} />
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
          {t('settings.backToBoards')}
        </Link>
        <h1 className={styles.h1} dir="auto">{data.workspace.name}</h1>
        <p className={styles.sub}>{t('settings.sub')}</p>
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
  const { t } = useT();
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
      setError(t('workspace.nameMissing'));
      return;
    }
    setBusy(true);
    try {
      await api(`/workspaces/${workspaceId}`, { method: 'PATCH', body: { name: value.trim() }, mutationId: newId() });
      await useSession.getState().refreshWorkspaces();
      await useWorkspaces.getState().load(workspaceId);
      toast(t('settings.nameSaved'));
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
        {t('settings.name')}
      </h2>
      {canManage ? (
        <form onSubmit={submit} noValidate style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <TextField label={t('workspace.name')} value={value} onChange={(e) => setValue(e.target.value)} error={error} maxLength={80} style={{ flex: '1 1 260px' }} />
          <Button type="submit" busy={busy} disabled={value.trim() === name}>
            {t('settings.saveName')}
          </Button>
        </form>
      ) : (
        <p className={styles.hint}>{t('settings.renameRestricted')}</p>
      )}
    </section>
  );
}

function MembersSection({ workspaceId, members, role, isOwner, userId }: { workspaceId: string; members: Member[]; role: Role | undefined; isOwner: boolean; userId: string | null }) {
  const { t } = useT();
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
      toast(t('members.removed', { name: m.name.replace(/^Sample:\s*/, '') }));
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
        {t('members.title', { count: members.length })}
      </h2>
      <p className={styles.hint}>{t('members.roles')}</p>
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          {error}
        </p>
      ) : null}
      <div style={{ overflowX: 'auto' }}>
        <table className={styles.table}>
          <caption className="visually-hidden">{t('members.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('members.name')}</th>
              <th scope="col">{t('members.role')}</th>
              <th scope="col">
                <span className="visually-hidden">{t('members.actions')}</span>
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
                        <bdi>{m.name.replace(/^Sample:\s*/, '')}</bdi>
                        {self ? <span style={{ color: 'var(--ink-3)' }}> {t('members.you')}</span> : null}
                      </span>
                    </span>
                  </td>
                  <td>
                    {canChange ? (
                      <>
                        <label className="visually-hidden" htmlFor={`role-${m.userId}`}>
                          {t('members.roleFor', { name: m.name })}
                        </label>
                        <select id={`role-${m.userId}`} className={styles.code} style={{ fontFamily: 'inherit', fontSize: 'var(--fs-sm)', padding: '0 8px', minHeight: 32 }} value={m.role} disabled={busyId === m.userId} onChange={(e) => void setMemberRole(m, e.target.value as Role)}>
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {t(`role.${r}`)}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : (
                      t(`role.${m.role}`)
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {canRemove ? (
                      <Button variant="ghost" size="small" onClick={() => setConfirm(m)}>
                        {t('common.remove')}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm ? t('members.removeTitle', { name: confirm.name.replace(/^Sample:\s*/, '') }) : t('members.removeUnknownTitle')}>
        <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
          <p style={{ color: 'var(--ink-2)' }}>{t('members.removeBody')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
            <Button onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" busy={!!confirm && busyId === confirm.userId} onClick={() => confirm && void remove(confirm)}>
              {t('members.removeConfirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}

function InviteSection({ workspaceId, isOwner, members }: { workspaceId: string; isOwner: boolean; members: Member[] }) {
  const { t, longDay } = useT();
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
      toast(t('invites.withdrawn'));
    } catch (err) {
      toast(t('invites.withdrawFailed', { reason: describeError(err) }), { tone: 'error' });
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
      toast(t('invites.copied'));
    } catch {
      field.current?.select();
      toast(t('invites.selectAndCopy'), { ttlMs: 7000 });
    }
  }

  return (
    <section className={styles.section} aria-labelledby="invite-h">
      <h2 id="invite-h" className={styles.h2}>
        {t('invites.title')}
      </h2>
      <p className={styles.hint}>{t('invites.hint')}</p>
      <div style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <SelectField label={t('invites.role')} value={role} onChange={(e) => setRole(e.target.value as Role)} style={{ minWidth: 200 }}>
          {ROLES.filter((r) => r !== 'owner' && (r !== 'admin' || isOwner)).map((r) => (
            <option key={r} value={r}>
              {t(`role.${r}`)}
            </option>
          ))}
        </SelectField>
        <Button variant="primary" busy={busy} onClick={createLink}>
          {t('invites.create')}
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
            <input ref={field} readOnly value={link.url} dir="ltr" aria-label={t('invites.link')} className={styles.code} style={{ flex: '1 1 320px', minHeight: 36, fontSize: 'var(--fs-sm)' }} onFocus={(e) => e.currentTarget.select()} />
            <Button onClick={copy}>{t('invites.copy')}</Button>
          </div>
          <p className={styles.hint}>{t('invites.expires', { date: longDay(link.expires.slice(0, 10)) })}</p>
        </div>
      ) : null}
      {listError ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          {t('invites.loadFailed', { reason: listError })}
        </p>
      ) : null}
      {open ? (
        <div className={styles.stack}>
          <h3 id="open-links-h" style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, margin: 0 }}>
            {t('invites.open', { count: open.length })}
          </h3>
          {open.length === 0 ? <p className={styles.hint}>{t('invites.none')}</p> : null}
          <ul aria-labelledby="open-links-h" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-2)' }}>
            {open.map((i) => {
              const by = members.find((m) => m.userId === i.createdBy)?.name ?? t('invites.formerMember');
              return (
                <li key={i.id} style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 'var(--fs-sm)' }}>
                  <span>
                    {t(`role.${i.role}`)} <span style={{ color: 'var(--ink-3)' }}>{t('invites.meta', { name: by, date: longDay(i.expiresAt.slice(0, 10)) })}</span>
                  </span>
                  <Button size="small" aria-label={t('invites.withdrawLabel', { role: t(`role.word.${i.role}`), name: by })} onClick={() => void withdraw(i)}>
                    {t('invites.withdraw')}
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
  const { t } = useT();
  const [name, setName] = useState('');
  const [colour, setColour] = useState<LabelColour>('blue');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('labels.nameMissing'));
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
      toast(t('labels.changeFailed', { reason: describeError(err) }), { tone: 'error' });
    }
  }

  async function remove(l: Label) {
    try {
      await api(`/workspaces/${workspaceId}/labels/${l.id}`, { method: 'DELETE', mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
      toast(t('labels.deleted', { name: l.name }));
    } catch (err) {
      toast(t('labels.deleteFailed', { reason: describeError(err) }), { tone: 'error' });
    }
  }

  return (
    <section className={styles.section} aria-labelledby="labels-h">
      <h2 id="labels-h" className={styles.h2}>
        {t('labels.title', { count: labels.length })}
      </h2>
      <p className={styles.hint}>{t('labels.hint')}</p>
      {labels.length === 0 ? <p className={styles.hint}>{t('labels.none')}</p> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-2)' }}>
        {labels.map((l) => (
          <li key={l.id} style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'center', flexWrap: 'wrap' }}>
            <LabelChip name={l.name} colour={l.color} />
            {canManage ? (
              <>
                <label className="visually-hidden" htmlFor={`lname-${l.id}`}>
                  {t('labels.nameOf', { name: l.name })}
                </label>
                <input
                  id={`lname-${l.id}`}
                  defaultValue={l.name}
                  dir="auto"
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
                  {t('labels.colourOf', { name: l.name })}
                </label>
                <select id={`lcol-${l.id}`} value={l.color} onChange={(e) => void patch(l, { color: e.target.value as LabelColour })} className={styles.code} style={{ fontFamily: 'inherit', fontSize: 'var(--fs-sm)', minHeight: 32 }}>
                  {COLOURS.map((c) => (
                    <option key={c} value={c}>
                      {t(`colour.${c}`)}
                    </option>
                  ))}
                </select>
                <Button variant="ghost" size="small" onClick={() => void remove(l)}>
                  {t('common.delete')}
                </Button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <form onSubmit={add} noValidate style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <TextField label={t('labels.new')} value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={40} placeholder={t('labels.placeholder')} style={{ flex: '1 1 200px' }} />
          <SelectField label={t('labels.colour')} value={colour} onChange={(e) => setColour(e.target.value as LabelColour)} style={{ minWidth: 120 }}>
            {COLOURS.map((c) => (
              <option key={c} value={c}>
                {t(`colour.${c}`)}
              </option>
            ))}
          </SelectField>
          <Button type="submit" busy={busy}>
            {t('labels.add')}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

function ArchivedBoards({ workspaceId, boards }: { workspaceId: string; boards: BoardSummary[] }) {
  const { t } = useT();
  return (
    <section className={styles.section} aria-labelledby="arch-boards-h">
      <h2 id="arch-boards-h" className={styles.h2}>
        {t('archivedBoards.title', { count: boards.length })}
      </h2>
      {boards.length === 0 ? <p className={styles.hint}>{t('archivedBoards.none')}</p> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-2)' }}>
        {boards.map((b) => (
          <li key={b.id} style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span dir="auto">{b.name}</span>
            <Button
              size="small"
              onClick={async () => {
                try {
                  await api(`/boards/${b.id}`, { method: 'PATCH', body: { archived: false }, mutationId: newId() });
                  await useWorkspaces.getState().load(workspaceId);
                  toast(t('archivedBoards.restored', { name: b.name }));
                } catch (err) {
                  toast(t('archivedBoards.restoreFailed', { reason: describeError(err) }), { tone: 'error' });
                }
              }}
            >
              {t('common.restore')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LeaveSection({ workspaceId, userId }: { workspaceId: string; userId: string | null }) {
  const router = useRouter();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className={styles.section} aria-labelledby="leave-h">
      <h2 id="leave-h" className={styles.h2}>
        {t('leave.title')}
      </h2>
      <p className={styles.hint}>{t('leave.hint')}</p>
      <div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          {t('leave.button')}
        </Button>
      </div>
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
          {error}
        </p>
      ) : null}
      <Dialog open={open} onClose={() => setOpen(false)} title={t('leave.confirmTitle')}>
        <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
          <p style={{ color: 'var(--ink-2)' }}>{t('leave.confirmBody')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
            <Button onClick={() => setOpen(false)}>{t('leave.stay')}</Button>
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
              {t('leave.title')}
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
