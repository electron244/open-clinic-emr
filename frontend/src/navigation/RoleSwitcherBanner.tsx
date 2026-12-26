import { useState } from 'react';
import { View } from 'react-native';

import { messageOf } from '@/api/client';
import { useOverlay } from '@/components/Overlay';
import { Button, Row, T } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { color, space } from '@/theme';
import type { Role } from '@/types';
import { roleName } from '@/utils/labels';

/**
 * Demo only. Switching really signs in as another demo account, through an endpoint
 * that does not exist unless the server runs with DEMO_MODE on a demo database.
 */
export function RoleSwitcherBanner() {
  const { session, demoSignIn } = useAuth();
  const { toast } = useOverlay();
  const [busy, setBusy] = useState<Role | null>(null);
  if (!session?.demo_mode) return null;
  const go = async (role: Role) => {
    setBusy(role);
    try { await demoSignIn(role); } catch (e) { toast(messageOf(e), 'error'); }
    setBusy(null);
  };
  return (
    <View style={{ backgroundColor: color.amberSoft, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="label" c={color.amber}>Demo with fictional records. View as:</T>
        <Row>{(['owner', 'doctor', 'receptionist'] as Role[]).map((r) => (
          <Button key={r} small tone={session.user.role === r ? 'primary' : 'secondary'} title={roleName[r]} busy={busy === r} onPress={() => { if (session.user.role !== r) void go(r); }} />
        ))}</Row>
      </Row>
    </View>
  );
}
