import { useEffect, useState } from 'react'
import { useSetup } from '../../api/queries'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { MarkdownView } from '../../components/Markdown'
import { readNotesSeen, RELEASES, releasesSince, storeNotesSeen, type Release } from '../../lib/releaseNotes'
import { canUpdate } from '../../shell/shell'
import styles from './ReleaseNotes.module.css'

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

interface Props {
  open: boolean
  title: string
  releases: readonly Release[]
  onClose: () => void
}

export function ReleaseNotesDialog({ open, title, releases, onClose }: Props) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      size="reading"
      actions={
        <Button variant="primary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {/* Takes focus, so the arrow keys scroll it. */}
      <div className={styles.notes} role="region" aria-label="Changes" tabIndex={0}>
        {open &&
          releases.map((release) => (
            <section key={release.version} className={styles.release}>
              <h3 className={styles.version}>
                Version {release.version}
                {release.date && <span className={styles.date}> {dateFormat.format(release.date)}</span>}
              </h3>
              <MarkdownView text={release.notes} />
            </section>
          ))}
      </div>
    </Dialog>
  )
}

/** Only the desktop app is updated; a browser tab has no version of its own. */
export function WhatsNew() {
  return canUpdate() ? <NewSinceUpdate /> : null
}

/** Shows what is new the first time the app opens after an update, until it is closed. */
function NewSinceUpdate() {
  const setupDone = useSetup().data?.setup_done
  const [seen, setSeen] = useState(readNotesSeen)
  const newest = RELEASES[0]?.version ?? null
  // Someone who has not set the app up yet just installed it: to them nothing is new.
  if (setupDone === false && seen !== newest) setSeen(newest)
  useEffect(() => {
    if (seen !== null) storeNotesSeen(seen)
  }, [seen])
  const news = releasesSince(RELEASES, seen)
  const open = setupDone === true && news.length > 0
  return <ReleaseNotesDialog open={open} title="What’s new in AfterWords" releases={news} onClose={() => setSeen(newest)} />
}
