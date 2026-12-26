import { TicketPlus } from '@/components/icons';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { CheckInDialog, EditVisitDialog, QUEUE_POLL_MS, RefreshNote, VisitRow, useQueueActions } from '@/components/queue';
import { Button, Choice, Empty, Loaded, Page, Panel, Row, SearchBox } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { useDebounced, useQuery } from '@/hooks/useQuery';
import { space } from '@/theme';
import type { Visit, VisitStatus } from '@/types';
import { formatDay, today } from '@/utils/dates';
import { visitStatus } from '@/utils/labels';

export function QueueScreen() {
  const user = useAuth().user!;
  const { doctors } = useClinic();
  const [doctor, setDoctor] = useState(user.is_clinician ? user.id : '');
  const [status, setStatus] = useState<VisitStatus | ''>('');
  const [q, setQ] = useState('');
  const term = useDebounced(q);
  const [checkIn, setCheckIn] = useState(false);
  const [edit, setEdit] = useState<Visit | null>(null);
  const query = useQuery(() => api.queue({ doctor_id: doctor, status, q: term }), [doctor, status, term], { pollMs: QUEUE_POLL_MS });
  const actions = useQueueActions(query.reload);
  const filtered = !!(status || term);
  return (
    <Page title="Queue" subtitle={formatDay(today(), true)} onRefresh={query.reload} refreshing={query.refreshing} actions={
      <>
        {doctor ? <Button tone="secondary" title="Call next patient" busy={actions.busy} onPress={() => actions.callNext(doctor)} /> : null}
        <Button icon={TicketPlus} title="Check in" onPress={() => setCheckIn(true)} />
      </>}>
      <View style={{ gap: space.md }}>
        {doctors.length > 1 ? <Choice value={doctor} onChange={setDoctor} options={[{ value: '', label: 'All doctors' }, ...doctors.map((d) => ({ value: d.id, label: d.full_name }))]} /> : null}
        <Row gap={space.md}>
          <SearchBox value={q} onChange={setQ} placeholder="Search by name, phone, ID or token" />
          <Choice value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, ...(Object.keys(visitStatus) as VisitStatus[]).map((v) => ({ value: v, label: visitStatus[v] }))]} />
        </Row>
      </View>
      <Panel flush title="Today's tokens" action={<RefreshNote updatedAt={query.updatedAt} />}>
        <Loaded query={query} empty={filtered ? <Empty title="No visits match" hint="Clear the search or choose another status." />
          : <Empty title="No visits yet today" hint="Check in a patient to give the first token." action={<Button icon={TicketPlus} title="Check in" onPress={() => setCheckIn(true)} />} />}>
          {(list) => list.map((v, i) => <VisitRow key={v.id} v={v} last={i === list.length - 1} actions={actions} onEdit={setEdit} />)}
        </Loaded>
      </Panel>
      {checkIn ? <CheckInDialog onClose={() => setCheckIn(false)} onDone={() => void query.reload()} /> : null}
      {edit ? <EditVisitDialog visit={edit} onClose={() => setEdit(null)} reload={query.reload} onCancelVisit={() => actions.cancel(edit)} /> : null}
    </Page>
  );
}
