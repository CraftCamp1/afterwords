import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { resetClient } from '../api/client'
import { Button } from '../components/Button'
import { LogoLoader } from '../components/LogoLoader'
import { Loading } from '../components/States'
import {
  answerFlushRequests,
  getServiceStatus,
  isRestoring,
  onServiceStatus,
  onShellBusy,
  reloadPage,
  restartService,
  type ServiceStatus,
} from './shell'
import styles from './ShellGate.module.css'

/**
 * Desktop app only: shows the app once the shell has started the service, and a clear screen with
 * Retry when it could not start or stopped. The app stays mounted behind that screen, so typed
 * notes survive a restart of the service.
 */
export function ShellGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<ServiceStatus>({ state: 'starting' })
  const [hasRun, setHasRun] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const apply = (next: ServiceStatus) => {
      if (!active) return
      if (next.state === 'running' && isRestoring()) {
        // Everything on the page is from before the restore. The old connection stays, so that a note
        // still waiting to be saved cannot reach the restored data.
        reloadPage()
        return
      }
      if (next.state === 'running') {
        // A restarted service has a new token.
        resetClient()
        void queryClient.invalidateQueries()
        setHasRun(true)
      }
      setStatus(next)
    }
    const showBusy = (message: string | null) => {
      if (active) setBusy(message)
    }
    const listeners = Promise.all([onServiceStatus(apply), answerFlushRequests(), onShellBusy(showBusy)])
    void listeners.then(() => getServiceStatus()).then(apply, (error: unknown) => {
      apply({ state: 'failed', message: String(error), logDir: '' })
    })
    return () => {
      active = false
      void listeners.then((unlisten) => {
        for (const stop of unlisten) stop()
      })
    }
  }, [queryClient])

  const retry = () => {
    setRetryError(null)
    restartService().catch((error: unknown) => setRetryError(String(error)))
  }

  const busyScreen = busy === null ? null : (
    <div className={`${styles.screen} ${styles.overlay}`}>
      <div className={styles.card} role="status">
        <p className={styles.title}>{busy}</p>
        <Loading label="Please wait" />
      </div>
    </div>
  )

  const screen = busyScreen ?? (status.state === 'running' ? null : (
    <div className={hasRun ? `${styles.screen} ${styles.overlay}` : styles.screen}>
      {status.state === 'failed' ? (
        <div className={styles.card} role="alert">
          <p className={styles.title}>{hasRun ? 'The service stopped' : 'The service could not be started'}</p>
          <p className={styles.text}>
            AfterWords needs its local service for recording and for your meetings. Nothing was deleted.
          </p>
          <p className={styles.detail}>{status.message}</p>
          {status.logDir && <p className={styles.text}>The log is in {status.logDir}</p>}
          {retryError && <p className={styles.text}>{retryError}</p>}
          <Button variant="primary" className={styles.action} onClick={retry}>
            Retry
          </Button>
        </div>
      ) : hasRun ? (
        <div className={styles.card}>
          <p className={styles.title}>Starting the service again</p>
          <Loading label="Starting the service" />
        </div>
      ) : (
        <div className={styles.splash}>
          <LogoLoader label="Starting AfterWords" />
          <p className={styles.slow}>The first start can take a few minutes.</p>
        </div>
      )}
    </div>
  ))

  return (
    <>
      {hasRun && (
        <div className={styles.app} inert={screen !== null}>
          {children}
        </div>
      )}
      {screen}
    </>
  )
}
