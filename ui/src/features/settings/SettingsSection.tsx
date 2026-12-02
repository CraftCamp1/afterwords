import { useState, type SubmitEvent, type ReactNode } from 'react'
import { errorText } from '../../api/errors'
import { useUpdateSettings } from '../../api/queries'
import type { Settings } from '../../api/types'
import { Button } from '../../components/Button'
import { settingsDiff, type SettingsKey } from '../../lib/settings'
import styles from './SettingsPage.module.css'

export interface Draft {
  get: <K extends SettingsKey>(key: K) => Settings[K]
  set: <K extends SettingsKey>(key: K, value: Settings[K]) => void
}

interface Props {
  id: string
  title: string
  description?: ReactNode
  settings: Settings
  keys: readonly SettingsKey[]
  children: (draft: Draft) => ReactNode
  extra?: ReactNode
}

/** A settings group with its own draft: Save sends only the fields that changed. */
export function SettingsSection({ id, title, description, settings, keys, children, extra }: Props) {
  const [draft, setDraft] = useState<Partial<Settings>>({})
  const [saved, setSaved] = useState(false)
  const update = useUpdateSettings()
  const patch = settingsDiff(settings, draft, keys)
  const dirty = Object.keys(patch).length > 0

  const api: Draft = {
    get: (key) => draft[key] ?? settings[key],
    set: (key, value) => {
      setSaved(false)
      setDraft((d) => ({ ...d, [key]: value }))
    },
  }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!dirty) return
    update.mutate(patch, {
      onSuccess: () => {
        setDraft({})
        setSaved(true)
      },
    })
  }

  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.sectionTitle} tabIndex={-1}>
        {title}
      </h2>
      {description && <div className={styles.sectionText}>{description}</div>}
      {extra}
      <form className={styles.form} onSubmit={submit}>
        {children(api)}
        <div className={styles.formActions}>
          <Button type="submit" variant="primary" size="sm" disabled={!dirty || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
          {dirty && (
            <Button size="sm" variant="ghost" onClick={() => setDraft({})}>
              Discard changes
            </Button>
          )}
          <span className={styles.formStatus} aria-live="polite">
            {update.error ? (
              <span className={styles.error}>{errorText(update.error)}</span>
            ) : saved && !dirty ? (
              'Saved'
            ) : (
              ''
            )}
          </span>
        </div>
      </form>
    </section>
  )
}
