import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api } from '@/api';
import type { Clinic, Doctor, Service } from '@/types';
import { setClinicZone } from '@/utils/dates';

import { useAuth } from './AuthContext';

interface ClinicState { clinic: Clinic; doctors: Doctor[]; services: Service[]; reloadLists: () => Promise<void> }
const Ctx = createContext<ClinicState | null>(null);
export const useClinic = () => useContext(Ctx)!;

/** Clinic profile plus the short lists most forms need. */
export function ClinicProvider({ clinic, children }: { clinic: Clinic; children: React.ReactNode }) {
  const { user } = useAuth();
  const [lists, setLists] = useState<{ doctors: Doctor[]; services: Service[] }>({ doctors: [], services: [] });
  setClinicZone(clinic.timezone);

  const reloadLists = useCallback(async () => {
    const [doctors, services] = await Promise.all([api.doctors(), api.services()]);
    setLists({ doctors, services });
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => reloadLists().catch(() => { timer = setTimeout(attempt, 5000); });
    void attempt();
    return () => clearTimeout(timer);
  }, [reloadLists, user?.id]);

  const value = useMemo(() => ({ clinic, ...lists, reloadLists }), [clinic, lists, reloadLists]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
