import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { api } from '@/lib/api'
import type { Person } from '@/lib/hub'
import { Card, Divider, EmptyState, Field, ListRow, QueryView, C } from '@/components/ui'

/** Searchable colleague list. `picked` present = tick several; absent = tap one. */
export function PeoplePicker({ exclude = [], picked, onPick }: {
  exclude?: string[]; picked?: string[]; onPick: (userId: string) => void
}) {
  const [search, setSearch] = useState('')
  const q = useQuery({ queryKey: ['hub-people'], queryFn: () => api.get<Person[]>('/api/hub/people') })

  return (
    <QueryView
      query={q}
      isEmpty={(d) => d.every((p) => exclude.includes(p.userId))}
      empty={<EmptyState icon="people-outline" title="No one else to add yet" body="Colleagues appear once they have an AdminOS login." />}
    >
      {(people) => {
        const options = people.filter((p) => !exclude.includes(p.userId))
        const shown = options.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
        return (
          <>
            {options.length > 6 ? <Field label="Search" value={search} onChangeText={setSearch} placeholder="Name" /> : null}
            <Card className="py-1">
              {shown.map((p, i) => (
                <PersonRow key={p.userId} person={p} first={i === 0} picked={picked?.includes(p.userId)} onPress={() => onPick(p.userId)} />
              ))}
              {shown.length === 0 ? <ListRow title="No one by that name" /> : null}
            </Card>
          </>
        )
      }}
    </QueryView>
  )
}

function PersonRow({ person, first, picked, onPress }: { person: Person; first: boolean; picked?: boolean; onPress: () => void }) {
  return (
    <>
      {first ? null : <Divider />}
      <ListRow
        title={person.name}
        subtitle={person.jobTitle ?? undefined}
        onPress={onPress}
        right={picked === undefined ? undefined : <Ionicons name={picked ? 'checkbox' : 'square-outline'} size={22} color={picked ? C.brand : C.dim} accessibilityLabel={picked ? 'Selected' : 'Not selected'} />}
      />
    </>
  )
}

export const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
