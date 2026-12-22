import { useState } from 'react'
import { Button } from '../../components/Button'
import { canPickFolder, pickFolder } from '../../shell/shell'

interface Props {
  /** Where the dialog opens: the folder in the field, if it exists. */
  start: string
  onPick: (folder: string) => void
  label?: string
}

/** Opens Windows' folder dialog, so the path need not be typed. Not there in a browser tab. */
export function ChooseFolder({ start, onPick, label = 'Choose folder' }: Props) {
  const [open, setOpen] = useState(false)
  if (!canPickFolder()) return null
  const choose = () => {
    setOpen(true)
    pickFolder(start.trim() || null)
      .then((folder) => {
        if (folder) onPick(folder)
      })
      // The typed path still works.
      .catch(() => undefined)
      .finally(() => setOpen(false))
  }
  return (
    <Button aria-disabled={open ? true : undefined} onClick={() => !open && choose()}>
      {label}
    </Button>
  )
}
