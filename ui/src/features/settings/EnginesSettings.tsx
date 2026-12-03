import { useEngines, useUpdateSettings } from '../../api/queries'
import { errorText } from '../../api/errors'
import type { EngineStatus, Settings } from '../../api/types'
import { ENGINES_SECTION_ID } from '../../app/openSettings'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import { ENGINE_ORDER, engineName, findEngine } from '../../lib/engines'
import { EngineLines, EngineSetup } from '../engines/EngineSetup'
import engineStyles from '../engines/Engines.module.css'
import styles from './SettingsPage.module.css'

/** One card per summary engine; first in Settings, since nothing gets summarized without one. */
export function EnginesSettings({ settings }: { settings: Settings }) {
  const engines = useEngines()
  const title = `${ENGINES_SECTION_ID}-title`
  return (
    <section id={ENGINES_SECTION_ID} className={styles.section} aria-labelledby={title}>
      <div className={styles.sectionHead}>
        <h2 id={title} className={styles.sectionTitle} tabIndex={-1}>
          Engines
        </h2>
      </div>
      <p className={styles.sectionText}>
        Recordings are always transcribed on this PC. The engine writes the summary from the transcript and your
        notes, and each one below says where that text goes. Keys are kept in Windows Credential Manager on this PC.
      </p>
      {engines.isPending && <Loading label="Checking the engines" />}
      {engines.isError && (
        <ErrorState title="The engines could not be loaded" error={engines.error} onRetry={() => void engines.refetch()} />
      )}
      {engines.data && (
        <ul className={engineStyles.cards}>
          {ENGINE_ORDER.map((name) => {
            const status = findEngine(engines.data, name)
            return status ? (
              <li key={name}>
                <EngineCard status={status} isDefault={settings.default_engine === name} />
              </li>
            ) : null
          })}
        </ul>
      )}
    </section>
  )
}

function EngineCard({ status, isDefault }: { status: EngineStatus; isDefault: boolean }) {
  const update = useUpdateSettings()
  const name = engineName(status.name, status)
  const titleId = `engine-${status.name}-title`
  return (
    <section id={`engine-${status.name}`} className={engineStyles.card} aria-labelledby={titleId}>
      <div className={engineStyles.head}>
        <h3 id={titleId} className={engineStyles.name}>
          {name}
        </h3>
        {isDefault ? (
          <span className={engineStyles.defaultMark}>
            <Icon name="check" size={13} />
            Default
          </span>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            disabled={!status.usable || update.isPending}
            title={status.usable ? undefined : 'Set this engine up first.'}
            aria-label={`Use ${name} as default`}
            onClick={() => update.mutate({ default_engine: status.name })}
          >
            Use as default
          </Button>
        )}
      </div>
      <EngineLines status={status} />
      {update.error && <p className={engineStyles.error}>Not saved: {errorText(update.error)}</p>}
      <EngineSetup status={status} />
    </section>
  )
}
