'use client';

import { useState } from 'react';
import { clearFilters, updateUrl } from '@/lib/url-filters';
import type { Due, Filters } from '@/lib/filters';
import type { Label, Member, Priority } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Popover } from '@/components/ui/Popover';
import { Sheet } from '@/components/ui/Sheet';
import { IconFilter } from '@/components/ui/icons';
import { useT } from '@/components/i18n/LocaleProvider';
import { PRIORITY_ORDER } from './labels';
import { useIsPhone } from './use-phone';
import styles from './board.module.css';

const DUES: Exclude<Due, 'any'>[] = ['overdue', 'today', 'week', 'none'];

export type FilterData = { filters: Filters; members: Member[]; labels: Label[]; me: string | null; matching: number };

/** The filters that are not the search: they have chips and are counted on the button. */
export const filterCount = (f: Filters) => [f.person, f.label, f.priority, f.due !== 'any'].filter(Boolean).length;

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className={styles.group}>
      <legend>{title}</legend>
      <div className={styles.choices}>{children}</div>
    </fieldset>
  );
}

/** One choice of each kind. Pressing the chosen one again takes it away. */
function Choices({ filters, members, labels, me }: Omit<FilterData, 'matching'>) {
  const { t } = useT();
  return (
    <>
      <Group title={t('filter.person')}>
        {members.map((m) => (
          <Chip key={m.userId} pressed={filters.person === m.userId} onClick={() => updateUrl({ person: filters.person === m.userId ? '' : m.userId })}>
            {m.userId === me ? t('board.you', { name: m.name }) : m.name}
          </Chip>
        ))}
      </Group>
      <Group title={t('filter.label')}>
        {labels.length === 0 ? <p className={styles.hint}>{t('filter.noLabels')}</p> : null}
        {labels.map((l) => (
          <Chip key={l.id} colour={l.color} pressed={filters.label === l.id} onClick={() => updateUrl({ label: filters.label === l.id ? '' : l.id })}>
            {l.name}
          </Chip>
        ))}
      </Group>
      <Group title={t('filter.priority')}>
        {PRIORITY_ORDER.map((p: Priority) => (
          <Chip key={p} pressed={filters.priority === p} onClick={() => updateUrl({ priority: filters.priority === p ? '' : p })}>
            {t(`priority.${p}`)}
          </Chip>
        ))}
      </Group>
      <Group title={t('filter.due')}>
        {DUES.map((due) => (
          <Chip key={due} pressed={filters.due === due} onClick={() => updateUrl({ due: filters.due === due ? 'any' : due })}>
            {t(`board.due.${due}`)}
          </Chip>
        ))}
      </Group>
    </>
  );
}

/** The Filter button: a popover beside it on a wide screen, a sheet with the number of results on a phone. */
export function FilterButton(data: FilterData) {
  const { t, number } = useT();
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const count = filterCount(data.filters);
  const label = count ? t('board.filterCount', { count }) : t('board.filter');
  const face = (
    <>
      <IconFilter size={14} />
      <span>{label}</span>
    </>
  );

  if (!phone) {
    return (
      <Popover label={label} triggerClassName={`${styles.tool} ${count ? styles.toolOn : ''}`} trigger={face}>
        <div className={styles.panel}>
          <Choices {...data} />
          <div className={styles.panelFoot}>
            <span className={styles.hint} role="status">
              {t('filter.match', { count: data.matching })}
            </span>
            {count || data.filters.q ? (
              <Button variant="ghost" size="small" onClick={clearFilters}>
                {t('table.clearFilters')}
              </Button>
            ) : null}
          </div>
        </div>
      </Popover>
    );
  }
  return (
    <>
      {/* The list names beside it need the width: the icon, and how many filters are on. */}
      <button type="button" className={`${styles.tool} ${count ? styles.toolOn : ''}`} aria-haspopup="dialog" aria-expanded={open} title={label} onClick={() => setOpen(true)}>
        <IconFilter size={16} />
        <span className="visually-hidden">{label}</span>
        {count ? (
          <span className={styles.badge} aria-hidden="true">
            {number(count)}
          </span>
        ) : null}
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('board.filters')}
        footer={
          <>
            {count || data.filters.q ? (
              <Button variant="ghost" onClick={clearFilters}>
                {t('table.clearFilters')}
              </Button>
            ) : null}
            <Button variant="primary" onClick={() => setOpen(false)}>
              {t('filter.show', { count: data.matching })}
            </Button>
          </>
        }
      >
        {open ? (
          <div className={styles.panel}>
            <Choices {...data} />
          </div>
        ) : null}
      </Sheet>
    </>
  );
}

/** What is filtering, each with its own way out. */
export function FilterChips({ filters, members, labels, me }: Omit<FilterData, 'matching'>) {
  const { t } = useT();
  const chips: { key: string; text: string; off: Partial<Filters> }[] = [];
  if (filters.person) {
    const name = members.find((m) => m.userId === filters.person)?.name ?? '';
    chips.push({ key: 'person', text: filters.person === me ? t('filter.chipMine') : t('filter.chipPerson', { name }), off: { person: '' } });
  }
  if (filters.label) chips.push({ key: 'label', text: t('filter.chipLabel', { name: labels.find((l) => l.id === filters.label)?.name ?? '' }), off: { label: '' } });
  if (filters.priority) chips.push({ key: 'priority', text: t(`priority.long.${filters.priority}`), off: { priority: '' } });
  if (filters.due !== 'any') chips.push({ key: 'due', text: t(`board.due.${filters.due}`), off: { due: 'any' } });
  if (!chips.length) return null;
  return (
    <div className={styles.chips} role="group" aria-label={t('board.filters')}>
      {chips.map((chip) => (
        <Chip key={chip.key} onRemove={() => updateUrl(chip.off)} removeLabel={t('common.removeNamed', { name: chip.text })}>
          {chip.text}
        </Chip>
      ))}
      <button type="button" className={styles.link} onClick={clearFilters}>
        {t('table.clearFilters')}
      </button>
    </div>
  );
}
