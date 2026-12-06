export const PICTURE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const MAX_PICTURE_BYTES = 8 * 1024 * 1024
export const TOO_LARGE = 'A picture can be at most 8 MB.'

/** The pictures among pasted or chosen files. */
export function picturesIn(files: Iterable<File>): File[] {
  return [...files].filter((file) => PICTURE_TYPES.includes(file.type))
}

/** A paste is a picture only when it holds no text: a copied table or paragraph often carries both. */
export function pastedPictures(data: Pick<DataTransfer, 'types' | 'files'>): File[] {
  return data.types.includes('text/plain') ? [] : picturesIn(data.files)
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('The picture could not be read.'))
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : ''
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.readAsDataURL(blob)
  })
}
