import { useRef, useState } from 'react'
import { errorText } from '../../api/errors'
import { usePictureActions, usePictures, usePictureUrl } from '../../api/queries'
import type { Picture } from '../../api/types'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { Icon } from '../../components/Icon'
import { cx } from '../../lib/cx'
import { PICTURE_TYPES, picturesIn } from '../../lib/pictures'
import styles from './NotePictures.module.css'

type Actions = ReturnType<typeof usePictureActions>

/** The pictures of a meeting's notes under the text: added by paste or from a file, opened by a click. */
export function NotePictures({ meetingId, actions }: { meetingId: number; actions: Actions }) {
  const pictures = usePictures(meetingId).data ?? []
  const [openId, setOpenId] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const { add, remove } = actions
  const open = pictures.find((p) => p.id === openId)
  const position = open ? pictures.indexOf(open) + 1 : 0
  const error = add.error ?? remove.error

  return (
    <div className={styles.pictures}>
      {pictures.length > 0 && (
        <ul className={styles.list} aria-label="Pictures">
          {pictures.map((picture, i) => (
            <li key={picture.id}>
              <Thumbnail meetingId={meetingId} picture={picture} name={`Picture ${i + 1}`} onOpen={() => setOpenId(picture.id)} />
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className={cx(styles.add, 'press')}
        aria-label="Add a picture"
        title="Add a picture, or paste one into your notes"
        disabled={add.isPending}
        onClick={() => input.current?.click()}
      >
        <Icon name="image" size={16} />
      </button>
      <input
        ref={input}
        type="file"
        accept={PICTURE_TYPES.join(',')}
        multiple
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          for (const file of picturesIn(e.target.files ?? [])) add.mutate(file)
          e.target.value = ''
        }}
      />
      {add.isPending && (
        <span className={styles.status} role="status">
          Adding the picture…
        </span>
      )}
      {error != null && !add.isPending && (
        <p className={styles.error} role="alert">
          {errorText(error)}
        </p>
      )}
      <Dialog
        open={open != null}
        title={`Picture ${position}`}
        size="wide"
        onClose={() => setOpenId(null)}
        actions={
          <>
            <Button
              variant="ghost"
              icon="trash"
              disabled={remove.isPending}
              onClick={() => {
                if (open) remove.mutate(open.id, { onSuccess: () => setOpenId(null) })
              }}
            >
              Delete the picture
            </Button>
            <Button onClick={() => setOpenId(null)}>Close</Button>
          </>
        }
      >
        {open && <Full meetingId={meetingId} picture={open} name={`Picture ${position}`} />}
      </Dialog>
    </div>
  )
}

interface ShownProps {
  meetingId: number
  picture: Picture
  name: string
}

function Thumbnail({ meetingId, picture, name, onOpen }: ShownProps & { onOpen: () => void }) {
  const url = usePictureUrl(meetingId, picture.id).data
  return (
    <button type="button" className={cx(styles.thumb, 'press')} aria-label={`${name}, open`} onClick={onOpen}>
      {url && <img src={url} alt="" />}
    </button>
  )
}

function Full({ meetingId, picture, name }: ShownProps) {
  const url = usePictureUrl(meetingId, picture.id).data
  return url ? <img className={styles.full} src={url} alt={name} /> : null
}
