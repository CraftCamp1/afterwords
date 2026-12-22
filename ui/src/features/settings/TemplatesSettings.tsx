import { useRef, useState } from 'react'
import { useTemplates, useUpdateTemplate } from '../../api/queries'
import type { Template } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/States'
import { useSavedFlash } from '../../lib/useSavedFlash'
import controls from '../../styles/controls.module.css'
import { SavedStatus } from './SavedStatus'
import styles from './SettingsPage.module.css'
import { useTypingSave } from './useTypingSave'

const KIND_LABEL: Record<Template['kind'], string> = {
  summary: 'Summary',
  combine: 'Compare and combine notes',
  code_insights: 'Code insights',
  ask: 'Questions about a meeting',
  resolve: 'Update combined summary with your choices',
}

const KIND_TEXT: Record<Template['kind'], string> = {
  summary: "Used for every summary. The meeting's title, date and length, the transcript and your notes are added after it.",
  combine:
    'Used when notes are compared and combined. The notes, and the transcript when there is one, are added after it; the answer format is fixed.',
  code_insights:
    'Used when you write code insights. The summary and the code snippets of its strongest matches are added after it; the transcript and your notes are never sent. The answer format is fixed.',
  ask: 'Used when you ask about a meeting. The summary, your notes, the transcript, earlier answers and the question are added after it; the answer format is fixed.',
  resolve:
    'Used when the combined summary is updated with your choices. The combined summary and each disagreement with your choice are added after it; the answer format is fixed.',
}

export function TemplatesSettings() {
  const templates = useTemplates()
  return (
    <section id="templates" className={styles.section} aria-labelledby="templates-title">
      <h2 id="templates-title" className={styles.sectionTitle} tabIndex={-1}>
        Templates
      </h2>
      <p className={styles.sectionText}>The instructions the summary engine gets. A change applies to the next summary or comparison.</p>
      {templates.isPending && <Loading label="Loading templates" />}
      {templates.isError && <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />}
      {templates.data?.map((t) => <TemplateForm key={t.id} template={t} />)}
    </section>
  )
}

function TemplateForm({ template }: { template: Template }) {
  const [prompt, setPrompt] = useState(template.prompt)
  const promptRef = useRef(prompt)
  const sent = useRef(template.prompt)
  const update = useUpdateTemplate()
  const saved = useSavedFlash()
  const id = `template-${template.id}`

  const typing = useTypingSave(() => {
    const next = promptRef.current
    if (next === sent.current || !next.trim()) return
    const before = sent.current
    sent.current = next
    // A failed save is sent again on the next blur.
    update.mutate({ id: template.id, prompt: next }, { onSuccess: saved.show, onError: () => (sent.current = before) })
  })

  const reset = () =>
    update.mutate(
      { id: template.id, reset: true },
      {
        onSuccess: (result) => {
          promptRef.current = sent.current = result.prompt
          setPrompt(result.prompt)
          saved.show()
        },
      },
    )

  return (
    <div className={styles.template}>
      <div className={styles.templateHead}>
        <label htmlFor={id} className={styles.templateName}>
          {KIND_LABEL[template.kind]}
          <span className={styles.templateState}>{template.is_default ? 'Default' : 'Edited'}</span>
        </label>
        <SavedStatus saved={saved.visible} error={update.error} />
      </div>
      <p className={styles.hint}>{KIND_TEXT[template.kind]}</p>
      <textarea
        id={id}
        className={controls.textarea}
        value={prompt}
        rows={8}
        maxLength={50_000}
        onChange={(e) => {
          promptRef.current = e.target.value
          setPrompt(e.target.value)
          typing.schedule()
        }}
        onBlur={typing.flush}
      />
      {template.has_default && !template.is_default && (
        <div className={styles.formActions}>
          <Button size="sm" variant="ghost" onClick={reset} disabled={update.isPending}>
            Reset to default
          </Button>
        </div>
      )}
    </div>
  )
}
