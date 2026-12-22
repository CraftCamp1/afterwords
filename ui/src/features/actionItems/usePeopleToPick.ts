import { useMemo } from 'react'
import { useActionItems, usePeople } from '../../api/queries'
import { peoplePicker, type PersonChoice } from '../../lib/actionItems'

/** Gives, per meeting, the people its items can be given to. */
export function usePeopleToPick(): (meetingId: number) => PersonChoice[] {
  const people = usePeople().data
  const items = useActionItems({}).data
  return useMemo(() => peoplePicker(people ?? [], items ?? []), [people, items])
}
