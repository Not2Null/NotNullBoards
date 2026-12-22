'use client';

// Development only, so its own words are written here and not in the catalogue.
import { useState, type ReactNode } from 'react';
import { LanguageMenu, LanguageSwitch } from '@/components/i18n/LanguageSwitch';
import { useT } from '@/components/i18n/LocaleProvider';
import { Avatar, AvatarStack } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import * as icons from '@/components/ui/icons';
import { LabelChip } from '@/components/ui/LabelChip';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/Menu';
import { Popover } from '@/components/ui/Popover';
import { SaveState } from '@/components/ui/SaveState';
import { Sheet } from '@/components/ui/Sheet';
import { EmptyState, ErrorState, Skeleton, SlipSkeleton } from '@/components/ui/States';
import { Switch } from '@/components/ui/Switch';
import { PERSON_COLOURS } from '@/lib/person-colours';
import { toast } from '@/lib/toast-store';
import type { LabelColour } from '@/lib/types';

const COLOURS: LabelColour[] = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'grey'];
const PEOPLE = ['Maya Lindqvist', 'مايا الخطيب', 'Tomas Okafor', 'ريم السالم', 'Jonah Whitlow', 'Priya Castellan'].map((name, i) => ({ name, color: PERSON_COLOURS[i]! }));
const nothing = () => {};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} style={{ display: 'grid', gap: 'var(--s-3)', paddingBlock: 'var(--s-4)', borderBlockEnd: 'var(--hairline)' }}>
      <h2 style={{ fontSize: 'var(--fs-md)', margin: 0 }}>{title}</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s-3)', alignItems: 'flex-start' }}>{children}</div>
    </section>
  );
}

export function Gallery() {
  const { t } = useT();
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>('system');
  const [dialog, setDialog] = useState<'dialog' | 'sheet' | null>(null);
  const [on, setOn] = useState(true);
  const [choice, setChoice] = useState<'board' | 'list'>('board');

  function pickTheme(next: typeof theme) {
    setTheme(next);
    if (next === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', next);
  }

  return (
    <main id="main" style={{ maxWidth: 900, margin: '0 auto', padding: 'var(--s-4)' }}>
      <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--fs-title)' }}>Shared pieces</h1>
      <div style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap', marginBlockStart: 'var(--s-3)' }}>
        <LanguageSwitch />
        <LanguageMenu />
        <Switch label="Theme" value={theme} onChange={pickTheme} options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: v }))} />
      </div>

      <Section title="Button">
        {(['primary', 'secondary', 'ghost', 'danger'] as const).flatMap((variant) => [
          <Button key={variant} variant={variant}>{variant}</Button>,
          <Button key={`${variant}-small`} variant={variant} size="small">small</Button>,
          <Button key={`${variant}-off`} variant={variant} disabled>disabled</Button>,
          <Button key={`${variant}-busy`} variant={variant} busy>busy</Button>,
        ])}
      </Section>

      <Section title="IconButton and icons">
        <IconButton label="Close">
          <icons.IconClose />
        </IconButton>
        <IconButton label="Undo" variant="secondary">
          <icons.IconUndo />
        </IconButton>
        <IconButton label="Off" disabled>
          <icons.IconDots />
        </IconButton>
        {Object.entries(icons).map(([name, Icon]) => (
          <span key={name} title={name} style={{ display: 'inline-flex', padding: 'var(--s-2)' }}>
            <Icon />
          </span>
        ))}
      </Section>

      <Section title="Field">
        <TextField label="Text" placeholder="Placeholder" />
        <TextField label="With a hint" hint="At least 8 characters." />
        <TextField label="With an error" defaultValue="nope" error="This value can't be saved." />
        <TextField label="Disabled" defaultValue="Fixed" disabled />
        <TextArea label="Long text" defaultValue="نص طويل يبدأ من اليمين" />
        <SelectField label="Select">
          <option>One</option>
          <option>Two</option>
        </SelectField>
      </Section>

      <Section title="Menu and Popover">
        <Menu label="Options" trigger={<icons.IconDots />} align="start">
          <MenuItem onSelect={() => toast('Renamed.')}>Rename</MenuItem>
          <MenuItem onSelect={nothing} disabled>Disabled</MenuItem>
          <MenuItem onSelect={nothing} checked>Chosen</MenuItem>
          <MenuItem onSelect={nothing} checked={false}>Not chosen</MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={nothing} danger>Archive</MenuItem>
        </Menu>
        <Popover label="Filter" trigger={<><icons.IconFilter /> Filter</>}>
          {(close) => (
            <div style={{ display: 'grid', gap: 'var(--s-3)' }}>
              <TextField label="Search" />
              <Button onClick={close}>Done</Button>
            </div>
          )}
        </Popover>
      </Section>

      <Section title="Dialog and Sheet">
        <Button onClick={() => setDialog('dialog')}>Open dialog</Button>
        <Button onClick={() => setDialog('sheet')}>Open sheet</Button>
        <Dialog open={dialog === 'dialog'} onClose={() => setDialog(null)} title="Dialog" footer={<Button onClick={() => setDialog(null)}>{t('common.close')}</Button>}>
          <TextField label="Name" />
        </Dialog>
        <Sheet open={dialog === 'sheet'} onClose={() => setDialog(null)} title="Sheet">
          <TextField label="Name" />
        </Sheet>
      </Section>

      <Section title="Switch">
        <Switch label="View" hideLabel={false} value={choice} onChange={setChoice} options={[{ value: 'board', label: t('board.tabBoard') }, { value: 'list', label: t('board.tabList') }]} />
      </Section>

      <Section title="Chip">
        {COLOURS.map((c) => (
          <LabelChip key={c} name={c} colour={c} />
        ))}
        <Chip>Plain</Chip>
        <Chip colour="teal" pressed={on} onClick={() => setOn(!on)}>Toggle</Chip>
        <Chip colour="violet" pressed={false} onClick={nothing}>Off</Chip>
        <Chip colour="red" pressed onClick={nothing}>On</Chip>
        <Chip colour="blue" pressed={false} onClick={nothing} disabled>Disabled</Chip>
        <Chip onRemove={nothing} removeLabel="Remove Mine">Mine</Chip>
      </Section>

      <Section title="Avatar">
        {PEOPLE.map((p) => (
          <Avatar key={p.name} name={p.name} color={p.color} size="lg" />
        ))}
        <AvatarStack people={PEOPLE} />
      </Section>

      <Section title="Toaster">
        <Button onClick={() => toast('Saved.')}>Message</Button>
        <Button onClick={() => toast("Couldn't save that.", { tone: 'error', ttlMs: 0 })}>Error that stays</Button>
        <Button onClick={() => toast('Task moved.', { ttlMs: 8000, action: { label: t('common.undo'), run: () => void toast('Undone.') } })}>With Undo</Button>
      </Section>

      <Section title="SaveState">
        <SaveState state="saving" />
        <SaveState state="saved" />
        <SaveState state="failed" onRetry={nothing} />
      </Section>

      <Section title="Skeleton">
        <div style={{ width: 240 }}>
          <Skeleton />
        </div>
        <div style={{ width: 'var(--column-w)' }}>
          <SlipSkeleton count={2} />
        </div>
      </Section>

      <Section title="EmptyState and ErrorState">
        <EmptyState title="No tasks yet" action={<Button variant="primary">Add task</Button>}>Tasks appear here.</EmptyState>
        <ErrorState message="The server didn't answer." onRetry={nothing} />
      </Section>
    </main>
  );
}
