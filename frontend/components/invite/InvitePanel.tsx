'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api, create, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { firstSteps } from '@/lib/remember';
import { useSession } from '@/lib/session-store';
import { toast } from '@/lib/toast-store';
import { useWorkspaces } from '@/lib/workspace-store';
import type { Role } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './invite.module.css';

type Invite = { id: string; role: Role; createdBy: string; expiresAt: string; boardId?: string | null };
type Made = { id: string; url: string; expiresAt: string; role: Role };

/** The day a moment falls on where the reader is, as YYYY-MM-DD. */
function localDay(iso: string) {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * Making, copying and withdrawing invitation links. The same controls sit in the dialog beside the faces and in the
 * workspace settings.
 */
export function InvitePanel({ workspaceId, boardId }: { workspaceId: string; boardId?: string }) {
  const { t, longDay } = useT();
  const myRole = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const demo = useSession((s) => s.user?.demo ?? false);
  const data = useWorkspaces((s) => s.byId[workspaceId]?.data ?? null);
  const members = data?.members;
  const canInvite = myRole === 'owner' || myRole === 'admin';
  const roles: Role[] = myRole === 'owner' ? ['member', 'viewer', 'admin'] : ['member', 'viewer'];

  const [role, setRole] = useState<Role>('member');
  const [made, setMade] = useState<Made | null>(null);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState<Invite[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const uid = useId();

  useEffect(() => {
    if (!useWorkspaces.getState().byId[workspaceId]?.data) void useWorkspaces.getState().load(workspaceId);
  }, [workspaceId]);

  // Read again when the members change: removing or demoting somebody withdraws links.
  const refresh = useCallback(
    () =>
      api<{ invites: Invite[] }>(`/workspaces/${workspaceId}/invites`).then(
        (r) => {
          setOpen(r.invites);
          setListError(null);
        },
        (err) => setListError(describeError(err)),
      ),
    [workspaceId],
  );
  useEffect(() => {
    if (canInvite) void refresh();
  }, [refresh, members, canInvite]);

  useEffect(() => {
    if (made) copyButton.current?.focus();
  }, [made]);

  if (myRole && !canInvite) return <p className={styles.note}>{t('invite.adminsOnly')}</p>;

  const workspaceName = data?.workspace.name ?? '';
  const boardName = boardId ? data?.boards.find((b) => b.id === boardId && !b.archived)?.name : undefined;
  // A link that was withdrawn elsewhere must not stay on show as if it worked.
  const shown = made && (!open || open.some((i) => i.id === made.id)) ? made : null;

  async function createLink() {
    setBusy(true);
    setError(null);
    try {
      const body = boardId ? { role, boardId } : { role };
      const { invite } = await create<{ invite: Invite & { token: string } }>(`/workspaces/${workspaceId}/invites`, body);
      await refresh();
      firstSteps.invited(workspaceId);
      setCopied(false);
      setMade({ id: invite.id, url: `${window.location.origin}/invite/${invite.token}`, expiresAt: invite.expiresAt, role: invite.role });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.url);
      setCopied(true);
      toast(t('invite.copiedToast'));
    } catch {
      field.current?.focus();
      field.current?.select();
      toast(t('invite.selectAndCopy'), { ttlMs: 7000 });
    }
  }

  async function withdraw(invite: Invite) {
    try {
      await api(`/workspaces/${workspaceId}/invites/${invite.id}`, { method: 'DELETE', mutationId: newId() });
      toast(t('invite.withdrawn'));
    } catch (err) {
      toast(t('invite.withdrawFailed', { reason: describeError(err) }), { tone: 'error' });
    }
    await refresh();
  }

  return (
    <div className={styles.panel}>
      <fieldset className={styles.roles}>
        <legend className={styles.legend}>{t('invite.role')}</legend>
        {roles.map((r) => (
          <label key={r} className={styles.role}>
            <input
              type="radio"
              name={`${uid}-role`}
              value={r}
              checked={role === r}
              aria-describedby={`${uid}-can-${r}`}
              onChange={() => {
                setRole(r);
                setMade(null);
              }}
            />
            <span className={styles.roleName}>{t(`role.${r}`)}</span>
            <span id={`${uid}-can-${r}`} className={styles.can}>
              {t(`invite.can.${r as 'member' | 'viewer' | 'admin'}`)}
            </span>
          </label>
        ))}
      </fieldset>

      <div className={styles.access}>
        <p>{t('invite.access')}</p>
        {workspaceName ? <p className={styles.quiet}>{t('invite.scope', { workspace: workspaceName })}</p> : null}
        {boardName ? <p className={styles.quiet}>{t('invite.landsOn', { board: boardName })}</p> : null}
        {demo ? <p className={styles.quiet}>{t('invite.demo')}</p> : null}
      </div>

      {shown ? (
        <div className={styles.made}>
          <div className={styles.linkRow}>
            <input ref={field} readOnly value={shown.url} dir="ltr" aria-label={t('invite.link')} className={styles.link} onFocus={(e) => e.currentTarget.select()} />
            <Button ref={copyButton} variant="primary" onClick={() => void copy()}>
              {copied ? t('invite.copied') : t('invite.copy')}
            </Button>
          </div>
          <p className={styles.quiet} role="status">
            {t('invite.until', { date: longDay(localDay(shown.expiresAt)) })}
          </p>
        </div>
      ) : (
        <div>
          <Button variant="primary" busy={busy} disabled={!canInvite} onClick={() => void createLink()}>
            {t('invite.create')}
          </Button>
        </div>
      )}

      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {listError ? (
        <p role="alert" className={styles.error}>
          {t('invite.loadFailed', { reason: listError })}
        </p>
      ) : null}

      {open ? (
        <section className={styles.open} aria-labelledby={`${uid}-open`}>
          <h3 id={`${uid}-open`} className={styles.openTitle}>
            {t('invite.openTitle', { count: open.length })}
          </h3>
          {open.length === 0 ? <p className={styles.quiet}>{t('invite.none')}</p> : null}
          <ul aria-labelledby={`${uid}-open`} className={styles.openList}>
            {open.map((i) => {
              const by = (members?.find((m) => m.userId === i.createdBy)?.name ?? t('invite.formerMember')).replace(/^Sample:\s*/, '');
              const target = i.boardId ? data?.boards.find((b) => b.id === i.boardId && !b.archived)?.name : undefined;
              return (
                <li key={i.id}>
                  <span className={styles.openText}>
                    <span className={styles.openRole}>{t(`role.${i.role}`)}</span>
                    <span className={styles.quiet}>{t('invite.madeBy', { name: by, date: longDay(localDay(i.expiresAt)) })}</span>
                    {target ? <span className={styles.quiet}>{t('invite.onBoard', { board: target })}</span> : null}
                  </span>
                  <Button size="small" aria-label={t('invite.withdrawLabel', { role: t(`role.word.${i.role}`), name: by })} onClick={() => void withdraw(i)}>
                    {t('invite.withdraw')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
