import { useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useTemplates, useUpdateTemplate } from '../../api/queries'
import type { Template } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/States'
import controls from '../../styles/controls.module.css'
import styles from './SettingsPage.module.css'

const KIND_TEXT: Record<Template['kind'], string> = {
  summary: 'Used for every summary. The transcript and your notes are added after it.',
  code: 'For the code insights of a later version.',
}

export function TemplatesSettings() {
  const templates = useTemplates()
  return (
    <section id="templates" className={styles.section} aria-labelledby="templates-title">
      <h2 id="templates-title" className={styles.sectionTitle} tabIndex={-1}>
        Templates
      </h2>
      <p className={styles.sectionText}>The instructions the summary engine gets. A change applies to the next summary.</p>
      {templates.isPending && <Loading label="Loading templates" />}
      {templates.isError && <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />}
      {templates.data?.map((t) => <TemplateForm key={`${t.id}:${t.prompt}`} template={t} />)}
    </section>
  )
}

function TemplateForm({ template }: { template: Template }) {
  const [prompt, setPrompt] = useState(template.prompt)
  const update = useUpdateTemplate()
  const dirty = prompt !== template.prompt
  const id = `template-${template.id}`

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    update.mutate({ id: template.id, prompt })
  }

  return (
    <form className={styles.template} onSubmit={submit}>
      <div>
        <label htmlFor={id} className={styles.templateName}>
          {template.kind === 'summary' ? 'Summary' : 'Code insight'}
          <span className={styles.templateState}>{template.is_default ? 'Default' : 'Edited'}</span>
        </label>
        <p className={styles.sectionText}>{KIND_TEXT[template.kind]}</p>
      </div>
      <textarea
        id={id}
        className={controls.textarea}
        value={prompt}
        rows={8}
        maxLength={50_000}
        onChange={(e) => setPrompt(e.target.value)}
      />
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" size="sm" disabled={!dirty || !prompt.trim() || update.isPending}>
          Save
        </Button>
        {template.has_default && !template.is_default && (
          <Button size="sm" onClick={() => update.mutate({ id: template.id, reset: true })} disabled={update.isPending}>
            Reset to default
          </Button>
        )}
        {update.error && <span className={styles.error}>{errorText(update.error)}</span>}
      </div>
    </form>
  )
}
