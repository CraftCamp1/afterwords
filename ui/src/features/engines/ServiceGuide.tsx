import { useState } from 'react'
import { Advanced } from '../../components/Advanced'
import { Icon } from '../../components/Icon'
import type { Guide, GuideStep } from '../../lib/services'
import { openPage, opensPages } from '../../shell/shell'
import buttons from '../../components/Button.module.css'
import { cx } from '../../lib/cx'
import styles from './Engines.module.css'

/** Numbered steps, each with the page it is done on. Open while there is something to do. */
export function ServiceGuide({ guide, open }: { guide: Guide; open: boolean }) {
  return (
    <Advanced title={guide.title} open={open}>
      <div className={styles.guide}>
        <ol className={styles.steps}>
          {guide.steps.map((step) => (
            <li key={step.text} className={styles.step}>
              <span>{step.text}</span>
              {step.page && <PageLink page={step.page} />}
            </li>
          ))}
        </ol>
        {guide.note && <p className={styles.status}>{guide.note}</p>}
      </div>
    </Advanced>
  )
}

function PageLink({ page }: { page: NonNullable<GuideStep['page']> }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={styles.page}>
      <a
        className={cx(buttons.button, buttons.secondary, buttons.sm)}
        href={page.url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => {
          if (!opensPages()) return
          e.preventDefault()
          setFailed(false)
          openPage(page.url).catch(() => setFailed(true))
        }}
      >
        <Icon name="open" size={14} />
        {page.label}
        <span className="visually-hidden">{' (in your browser)'}</span>
      </a>
      <span role="status" className={failed ? styles.pageFailed : 'visually-hidden'}>
        {failed ? `The browser did not open. Go to ${page.url}` : ''}
      </span>
    </span>
  )
}
