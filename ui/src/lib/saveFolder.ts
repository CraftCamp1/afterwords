import { canPickFolder, pickFolder } from '../shell/shell'

const KEY = 'meetingnotes.saveFolder'

function last(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/**
 * Asks where a file goes, starting in the folder chosen last time. Null when cancelled; undefined
 * where there is no folder dialog, such as a browser tab: the file then goes to the usual folder.
 */
export async function chooseSaveFolder(usual: string | undefined): Promise<string | undefined | null> {
  if (!canPickFolder()) return undefined
  let folder: string | null
  try {
    folder = await pickFolder(last() ?? usual ?? null)
  } catch {
    return undefined
  }
  if (!folder) return null
  try {
    localStorage.setItem(KEY, folder)
  } catch {
    // Not remembered; the next dialog starts in the usual folder.
  }
  return folder
}
