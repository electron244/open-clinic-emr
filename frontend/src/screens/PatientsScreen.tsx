import { UserPlus } from '@/components/icons';
import { useState } from 'react';

import { api } from '@/api';
import { PatientRow, useNav } from '@/components/records';
import { Button, Choice, Empty, Loaded, Page, Pager, Panel, Row, SearchBox } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useDebounced, useQuery } from '@/hooks/useQuery';
import { space } from '@/theme';

type Filter = 'all' | 'mine' | 'female' | 'male' | 'archived';

export function PatientsScreen() {
  const user = useAuth().user!;
  const nav = useNav();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const term = useDebounced(q);
  const query = useQuery(() => api.patients({
    q: term, page, sex: filter === 'female' || filter === 'male' ? filter : undefined, archived: filter === 'archived', seen_by_me: filter === 'mine',
  }), [term, filter, page]);
  const options: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' }, ...(user.is_clinician ? [{ value: 'mine' as const, label: 'Seen by me' }] : []),
    { value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'archived', label: 'Archived' },
  ];
  const register = <Button icon={UserPlus} title="Register patient" onPress={() => nav.navigate('PatientForm')} />;
  return (
    <Page title="Patients" subtitle={query.data ? `${query.data.total} ${query.data.total === 1 ? 'record' : 'records'}` : ' '} onRefresh={query.reload} refreshing={query.refreshing} actions={register}>
      <Row gap={space.md}>
        <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search by name, phone or ID" />
        <Choice value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={options} />
      </Row>
      <Panel flush>
        <Loaded query={query} rows={6} empty={term || filter !== 'all' ? <Empty title="No patients match" hint="Check the spelling, or search by phone number." />
          : <Empty title="No patients yet" hint="Register the first patient to start the clinic's records." action={register} />}>
          {(d) => (
            <>
              {d.items.map((p, i) => <PatientRow key={p.id} p={p} last={i === d.items.length - 1} />)}
              <Pager page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Loaded>
      </Panel>
    </Page>
  );
}
