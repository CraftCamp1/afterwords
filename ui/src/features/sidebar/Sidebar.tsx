import { useTags } from '../../api/queries'
import { Icon, type IconName } from '../../components/Icon'
import { TagDot } from '../../components/TagDot'
import { cx } from '../../lib/cx'
import type { Filters, SpaceFilter } from '../../lib/filters'
import { nextThemePreference, type ThemePreference } from '../../lib/theme'
import { SearchBox } from './SearchBox'
import styles from './Sidebar.module.css'

const SPACE_ITEMS: { value: SpaceFilter; label: string }[] = [
  { value: 'all', label: 'All meetings' },
  { value: 'work', label: 'Work' },
  { value: 'personal', label: 'Personal' },
]

const THEME_LABEL: Record<ThemePreference, { label: string; icon: IconName }> = {
  system: { label: 'Theme: system', icon: 'auto' },
  light: { label: 'Theme: light', icon: 'sun' },
  dark: { label: 'Theme: dark', icon: 'moon' },
}

interface Props {
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  settingsOpen: boolean
  onOpenSettings: () => void
  theme: { preference: ThemePreference; choose: (value: ThemePreference) => void }
  query: string
  onSearch: (query: string) => void
}

export function Sidebar({ filters, onFiltersChange, settingsOpen, onOpenSettings, theme, query, onSearch }: Props) {
  const tags = useTags()
  const themeInfo = THEME_LABEL[theme.preference]
  return (
    <nav className={styles.sidebar} aria-label="Meetings and settings">
      <SearchBox query={query} onSearch={onSearch} />
      <ul className={styles.group}>
        {SPACE_ITEMS.map((item) => {
          const current = !settingsOpen && filters.space === item.value
          return (
            <li key={item.value}>
              <button
                type="button"
                className={cx(styles.item, current && styles.current)}
                aria-current={current ? 'page' : undefined}
                onClick={() => onFiltersChange({ ...filters, space: item.value })}
              >
                {item.label}
              </button>
            </li>
          )
        })}
      </ul>

      <h2 className={styles.heading} id="sidebar-tags">
        Tags
      </h2>
      {tags.isError && <p className={styles.note}>Tags could not be loaded.</p>}
      {tags.data?.length === 0 && <p className={styles.note}>No tags yet. Add one from a meeting or in Settings.</p>}
      <ul className={cx(styles.group, styles.tags)} aria-labelledby="sidebar-tags">
        {tags.data?.map((tag) => {
          const active = filters.tagId === tag.id
          return (
            <li key={tag.id}>
              <button
                type="button"
                className={cx(styles.item, active && styles.current)}
                aria-pressed={active}
                onClick={() => onFiltersChange({ ...filters, tagId: active ? null : tag.id })}
              >
                <TagDot color={tag.color} />
                <span className={styles.tagName}>{tag.name}</span>
                <span className={cx(styles.count, 'num')}>{tag.meeting_count}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <div className={styles.footer}>
        <button
          type="button"
          className={cx(styles.item, settingsOpen && styles.current)}
          aria-current={settingsOpen ? 'page' : undefined}
          onClick={onOpenSettings}
        >
          <Icon name="settings" />
          Settings
        </button>
        <button
          type="button"
          className={styles.item}
          onClick={() => theme.choose(nextThemePreference(theme.preference))}
          title="Switch between system, light and dark"
        >
          <Icon name={themeInfo.icon} />
          {themeInfo.label}
        </button>
      </div>
    </nav>
  )
}
