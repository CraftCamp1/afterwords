import { useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useReplaceWords, useWords } from '../../api/queries'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/States'
import { parseWordList } from '../../lib/settings'
import controls from '../../styles/controls.module.css'
import styles from './SettingsPage.module.css'

export function WordsSettings() {
  const words = useWords()
  return (
    <section id="words" className={styles.section} aria-labelledby="words-title">
      <h2 id="words-title" className={styles.sectionTitle} tabIndex={-1}>
        Word list
      </h2>
      <p className={styles.sectionText}>
        Names and terms that help transcription. Keep it short: only the first 75 or so ordinary words are used.
      </p>
      {words.isPending && <Loading label="Loading the word list" />}
      {words.isError && <ErrorState error={words.error} onRetry={() => void words.refetch()} />}
      {words.data && <WordsForm key={words.data.words.join('\n')} initial={words.data.words} />}
    </section>
  )
}

function WordsForm({ initial }: { initial: string[] }) {
  const [text, setText] = useState(initial.join('\n'))
  const replace = useReplaceWords()
  const parsed = parseWordList(text)
  const dirty = parsed.join('\n') !== initial.join('\n')

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    replace.mutate(parsed)
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label htmlFor="words-input" className="visually-hidden">
        Words, one per line
      </label>
      <textarea
        id="words-input"
        className={controls.textarea}
        value={text}
        rows={6}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" size="sm" disabled={!dirty || replace.isPending}>
          Save
        </Button>
        <span className={styles.formStatus} aria-live="polite">
          {replace.error ? (
            <span className={styles.error}>{errorText(replace.error)}</span>
          ) : (
            `${parsed.length} ${parsed.length === 1 ? 'word' : 'words'}, one per line`
          )}
        </span>
      </div>
    </form>
  )
}
