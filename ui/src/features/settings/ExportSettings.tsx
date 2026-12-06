import { useState } from 'react'
import { errorText } from '../../api/errors'
import { useBatchExport, useExportFolders, useTags } from '../../api/queries'
import type { Settings } from '../../api/types'
import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { batchRequest, batchResultText, type BatchChoice } from '../../lib/batchExport'
import { useSpaceChoices } from '../../lib/spaces'
import controls from '../../styles/controls.module.css'
import { ChooseFolder } from './ChooseFolder'
import { SelectField, TextField } from './fields'
import { LogseqDbSettings } from './LogseqDbSettings'
import styles from './SettingsPage.module.css'
import { SettingsSection } from './SettingsSection'

export function ExportSettings({ settings }: { settings: Settings }) {
  const folders = useExportFolders()
  const fallback = folders.data?.default_export_dir
  const problem = folders.data?.logseq_graph_dir ? folders.data.logseq_problem : null
  return (
    <SettingsSection
      id="export"
      title="Export"
      settings={settings}
      keys={['export_dir', 'logseq_graph_dir', 'logseq_content']}
      description="Where exports are written. Files the app did not write are never overwritten."
    >
      {(d) => (
        <>
          <div className={styles.folders}>
            <TextField
              label="Folder for Markdown files"
              hint="Empty uses the folder shown in the box."
              placeholder={fallback}
              value={d.get('export_dir')}
              onChange={(v) => d.set('export_dir', v)}
              onBlur={d.commit}
              after={<ChooseFolder start={d.get('export_dir') || (fallback ?? '')} onPick={(v) => d.choose('export_dir', v)} />}
            />
            <TextField
              label="Logseq graph folder"
              hint="For a graph with page files. Leave empty for a database graph."
              value={d.get('logseq_graph_dir')}
              onChange={(v) => d.set('logseq_graph_dir', v)}
              onBlur={d.commit}
              after={<ChooseFolder start={d.get('logseq_graph_dir')} onPick={(v) => d.choose('logseq_graph_dir', v)} />}
            />
            {problem && <p className={styles.warning}>{problem}</p>}
            <SelectField
              label="What goes to Logseq"
              value={d.get('logseq_content')}
              onChange={(v) => d.choose('logseq_content', v === 'executive' || v === 'all' ? v : 'summary')}
              options={[
                { value: 'executive', label: 'Executive summary (the first section)' },
                { value: 'summary', label: 'Full summary' },
                { value: 'all', label: 'Everything: summary, notes and transcript' },
              ]}
            />
          </div>
          <LogseqDbSettings />
          <BatchExport logseqProblem={folders.data?.logseq_problem ?? null} />
        </>
      )}
    </SettingsSection>
  )
}

function BatchExport({ logseqProblem }: { logseqProblem: string | null }) {
  const spaces = useSpaceChoices()
  const tags = useTags()
  const batch = useBatchExport()
  const [chosen, setChoice] = useState<BatchChoice>({ space: '', tagId: null, from: '', to: '', target: 'file' })
  // The default space until another is chosen.
  const choice = { ...chosen, space: chosen.space || (spaces.defaultKey ?? 'all') }
  const change = (next: Partial<BatchChoice>) => {
    batch.reset()
    setChoice({ ...chosen, ...next })
  }
  const built = batchRequest(choice)
  const blocked = 'problem' in built ? built.problem : choice.target === 'logseq' ? logseqProblem : null
  const touched = choice.tagId != null || choice.from !== '' || choice.to !== ''

  return (
    <div className={styles.batch}>
      <h3 className={styles.subTitle}>Export several meetings</h3>
      <p className={styles.hint}>From one space or all, by tag, by dates or both. Meetings still being processed are left out.</p>
      <div className={styles.batchFields}>
        <SelectField
          label="Space"
          value={choice.space}
          onChange={(v) => change({ space: v })}
          options={[...spaces.options, { value: 'all', label: 'All' }]}
        />
        <SelectField
          label="Tag"
          value={choice.tagId == null ? '' : String(choice.tagId)}
          onChange={(v) => change({ tagId: v ? Number(v) : null })}
          options={[{ value: '', label: 'Any tag' }, ...(tags.data ?? []).map((t) => ({ value: String(t.id), label: t.name }))]}
        />
        <DateField label="From" value={choice.from} onChange={(from) => change({ from })} />
        <DateField label="To" value={choice.to} onChange={(to) => change({ to })} />
        <SelectField
          label="Export to"
          value={choice.target}
          onChange={(v) => change({ target: v === 'logseq' ? 'logseq' : 'file' })}
          options={[
            { value: 'file', label: 'Markdown files' },
            { value: 'logseq', label: 'Logseq' },
          ]}
        />
      </div>
      <div className={styles.formActions}>
        <Button
          variant="secondary"
          disabled={blocked != null || batch.isPending}
          onClick={() => {
            if ('request' in built) batch.mutate(built.request)
          }}
        >
          {batch.isPending ? 'Exporting…' : 'Export'}
        </Button>
        <span className={batch.isError ? styles.error : styles.hint} aria-live="polite">
          {batch.isError
            ? `Not exported: ${errorText(batch.error)}`
            : batch.data
              ? batchResultText(batch.data, choice.space)
              : touched && blocked
                ? blocked.replace(/\.$/, '')
                : ''}
        </span>
      </div>
    </div>
  )
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      {(id) => (
        <input id={id} type="date" className={controls.input} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  )
}
