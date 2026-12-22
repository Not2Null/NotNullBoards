'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, create, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';
import type { BoardSummary, Label, LabelColour, Member, Role } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { LabelChip } from '@/components/ui/LabelChip';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { InvitePanel } from '@/components/invite/InvitePanel';
import { Page, Section } from '@/components/shell/Page';
import styles from './settings.module.css';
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
      <Page title={t('workspace.notFound')} size="form">
        <EmptyState title={t('workspace.notFound')} action={<Button onClick={() => router.push('/start')}>{t('workspace.go')}</Button>}>
          {t('settings.notMember')}
        </EmptyState>
      </Page>
    );
  }
  if (!entry?.data) {
    return (
      <Page title={t('meta.settings')} size="form">
        {entry?.error ? <ErrorState message={entry.error} onRetry={() => void load(workspaceId)} /> : <Skeleton rows={5} label={t('settings.loading')} />}
      </Page>
    );
  }

  const data = entry.data;
  const isOwner = role === 'owner';
  const canManage = role === 'owner' || role === 'admin';

  return (
    <Page
      title={<bdi>{data.workspace.name}</bdi>}
      sub={t('settings.sub')}
      size="form"
      actions={
        <Link href={`/w/${workspaceId}`} className={styles.back}>
          {t('settings.backToBoards')}
        </Link>
      }
    >
      <NameSection workspaceId={workspaceId} name={data.workspace.name} canManage={canManage} />

      <MembersSection workspaceId={workspaceId} members={data.members} role={role} isOwner={isOwner} userId={userId} />

      <Section id="invite-h" title={t('invite.title')}>
        <div className={styles.invite}>
          <InvitePanel workspaceId={workspaceId} />
        </div>
      </Section>

      <LabelsSection workspaceId={workspaceId} labels={data.labels} canManage={canManage} />

      {canManage ? <ArchivedBoards workspaceId={workspaceId} boards={data.boards.filter((b) => b.archived)} /> : null}

      {role !== 'owner' ? <LeaveSection workspaceId={workspaceId} userId={userId} /> : null}
    </Page>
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
    <Section id="ws-name-h" title={t('settings.name')}>
      {canManage ? (
        <form onSubmit={submit} noValidate className={styles.inline}>
          <TextField className={styles.grow} label={t('workspace.name')} value={value} onChange={(e) => setValue(e.target.value)} error={error} maxLength={80} />
          <Button type="submit" busy={busy} disabled={value.trim() === name}>
            {t('settings.saveName')}
          </Button>
        </form>
      ) : (
        <p className={styles.quiet}>{t('settings.renameRestricted')}</p>
      )}
    </Section>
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

  const plain = (name: string) => name.replace(/^Sample:\s*/, '');

  return (
    <Section id="members-h" title={t('members.title', { count: members.length })} hint={t('members.roles')}>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <ul className={styles.rows} aria-label={t('members.caption')}>
        {members.map((m) => {
          const self = m.userId === userId;
          const canChange = isOwner && !self;
          const canRemove = !self && (isOwner || (role === 'admin' && m.role !== 'owner' && m.role !== 'admin'));
          return (
            <li key={m.userId} className={styles.person}>
              <Avatar name={m.name} color={m.color} size="lg" />
              <span className={styles.who}>
                <bdi>{plain(m.name)}</bdi>
                {self ? <span className={styles.you}> {t('members.you')}</span> : null}
              </span>
              <span className={styles.role}>
                {canChange ? (
                  <SelectField hideLabel label={t('members.roleFor', { name: plain(m.name) })} value={m.role} disabled={busyId === m.userId} onChange={(e) => void setMemberRole(m, e.target.value as Role)}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t(`role.${r}`)}
                      </option>
                    ))}
                  </SelectField>
                ) : (
                  t(`role.${m.role}`)
                )}
              </span>
              <span className={styles.act}>
                {canRemove ? (
                  <Button variant="ghost" size="small" aria-label={t('members.removeLabel', { name: plain(m.name) })} onClick={() => setConfirm(m)}>
                    {t('common.remove')}
                  </Button>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm ? t('members.removeTitle', { name: plain(confirm.name) }) : t('members.removeUnknownTitle')}>
        <div className={styles.dialog}>
          <p>{t('members.removeBody')}</p>
          <div className={styles.dialogActions}>
            <Button onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" busy={!!confirm && busyId === confirm.userId} onClick={() => confirm && void remove(confirm)}>
              {t('members.removeConfirm')}
            </Button>
          </div>
        </div>
      </Dialog>
    </Section>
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
    <Section id="labels-h" title={t('labels.title', { count: labels.length })} hint={t('labels.hint')}>
      {labels.length === 0 ? (
        <p className={styles.quiet}>{t('labels.none')}</p>
      ) : (
        <ul className={styles.rows}>
          {labels.map((l) => (
            <li key={l.id} className={canManage ? styles.label : styles.board}>
              <span className={styles.chipCell}>
                <LabelChip name={l.name} colour={l.color} />
              </span>
              {canManage ? (
                <>
                  <TextField
                    hideLabel
                    label={t('labels.nameOf', { name: l.name })}
                    defaultValue={l.name}
                    maxLength={40}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== l.name) void patch(l, { name: v });
                      else e.target.value = l.name;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                  <SelectField hideLabel label={t('labels.colourOf', { name: l.name })} value={l.color} onChange={(e) => void patch(l, { color: e.target.value as LabelColour })}>
                    {COLOURS.map((c) => (
                      <option key={c} value={c}>
                        {t(`colour.${c}`)}
                      </option>
                    ))}
                  </SelectField>
                  <span className={styles.act}>
                    <Button variant="ghost" size="small" aria-label={t('labels.deleteLabel', { name: l.name })} onClick={() => void remove(l)}>
                      {t('common.delete')}
                    </Button>
                  </span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <form onSubmit={add} noValidate className={`${styles.inline} ${styles.newLabel}`}>
          <TextField className={styles.grow} label={t('labels.new')} value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={40} placeholder={t('labels.placeholder')} />
          <SelectField label={t('labels.colour')} value={colour} onChange={(e) => setColour(e.target.value as LabelColour)}>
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
    </Section>
  );
}

function ArchivedBoards({ workspaceId, boards }: { workspaceId: string; boards: BoardSummary[] }) {
  const { t } = useT();

  async function restore(b: BoardSummary) {
    try {
      await api(`/boards/${b.id}`, { method: 'PATCH', body: { archived: false }, mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
      toast(t('archivedBoards.restored', { name: b.name }));
    } catch (err) {
      toast(t('archivedBoards.restoreFailed', { reason: describeError(err) }), { tone: 'error' });
    }
  }

  return (
    <Section id="arch-boards-h" title={t('archivedBoards.title', { count: boards.length })}>
      {boards.length === 0 ? (
        <p className={styles.quiet}>{t('archivedBoards.none')}</p>
      ) : (
        <ul className={styles.rows}>
          {boards.map((b) => (
            <li key={b.id} className={styles.board}>
              <bdi>{b.name}</bdi>
              <Button size="small" aria-label={t('archivedBoards.restoreLabel', { name: b.name })} onClick={() => void restore(b)}>
                {t('common.restore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function LeaveSection({ workspaceId, userId }: { workspaceId: string; userId: string | null }) {
  const router = useRouter();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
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
  }

  return (
    <Section id="leave-h" title={t('leave.title')} hint={t('leave.hint')}>
      <div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          {t('leave.button')}
        </Button>
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <Dialog open={open} onClose={() => setOpen(false)} title={t('leave.confirmTitle')}>
        <div className={styles.dialog}>
          <p>{t('leave.confirmBody')}</p>
          <div className={styles.dialogActions}>
            <Button onClick={() => setOpen(false)}>{t('leave.stay')}</Button>
            <Button variant="danger" busy={busy} onClick={() => void leave()}>
              {t('leave.title')}
            </Button>
          </div>
        </div>
      </Dialog>
    </Section>
  );
}
