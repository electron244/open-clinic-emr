import { NavigationContainer, createNavigationContainerRef, type LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { AppointmentsScreen } from '@/screens/AppointmentsScreen';
import { BillingScreen, InvoiceScreen, NewInvoiceScreen } from '@/screens/BillingScreens';
import { ConsultationScreen } from '@/screens/ConsultationScreen';
import { FinanceScreen } from '@/screens/FinanceScreen';
import { DoctorHomeScreen, OwnerHomeScreen, ReceptionistHomeScreen } from '@/screens/HomeScreens';
import { AccessDeniedScreen, NotFoundScreen } from '@/screens/MessageScreens';
import { PatientFormScreen } from '@/screens/PatientFormScreen';
import { PatientProfileScreen } from '@/screens/PatientProfileScreen';
import { PatientsScreen } from '@/screens/PatientsScreen';
import { QueueScreen } from '@/screens/QueueScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { color } from '@/theme';

import { Shell } from './Shell';
import type { Routes, Section } from './types';

const Stack = createNativeStackNavigator<Routes>();
const nav = createNavigationContainerRef<Routes>();

const linking: LinkingOptions<Routes> = {
  prefixes: ['openclinic://'],
  config: {
    initialRouteName: 'Home',
    screens: {
      Home: '', Queue: 'queue', Appointments: 'appointments', Patients: 'patients', PatientForm: 'patients/form/:id?', Patient: 'patients/:id',
      Consultation: 'consultations/:id', Billing: 'billing', NewInvoice: 'billing/new', Invoice: 'billing/:id', Finance: 'finance', Settings: 'settings',
      NotFound: '*',
    },
  },
};
const sectionOf: Partial<Record<keyof Routes, Section>> = {
  Home: 'Home', Queue: 'Queue', Consultation: 'Queue', Appointments: 'Appointments', Patients: 'Patients', Patient: 'Patients', PatientForm: 'Patients',
  Billing: 'Billing', NewInvoice: 'Billing', Invoice: 'Billing', Finance: 'Finance', Settings: 'Settings',
};

export function AppNavigator() {
  const user = useAuth().user!;
  const [current, setCurrent] = useState<Section | undefined>('Home');
  const sync = () => setCurrent(sectionOf[nav.getCurrentRoute()?.name as keyof Routes]);
  // Choosing a section starts it fresh on top of Home. Removing the old screens lets an unsaved consultation ask first.
  const select = (s: Section) => {
    const home = nav.getRootState()?.routes.find((r) => r.name === 'Home') ?? { name: 'Home' as const };
    const routes = s === 'Home' ? [home] : [home, { name: s }];
    nav.reset({ index: routes.length - 1, routes } as never);
  };
  const Home = user.role === 'receptionist' ? ReceptionistHomeScreen : user.is_clinician ? DoctorHomeScreen : OwnerHomeScreen;

  // These checks only shape the interface. The API refuses the same requests on its own.
  return (
    <NavigationContainer ref={nav} linking={linking} onReady={sync} onStateChange={sync}
      documentTitle={{ formatter: (options) => `${options?.title ?? 'Open Clinic EMR'} | Open Clinic EMR` }}>
      <Shell current={current} onSelect={select}>
        <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg }, animation: 'fade' }}>
          <Stack.Screen name="Home" component={Home} options={{ title: 'Today' }} />
          <Stack.Screen name="Queue" component={QueueScreen} />
          <Stack.Screen name="Appointments" component={AppointmentsScreen} />
          <Stack.Screen name="Patients" component={PatientsScreen} />
          <Stack.Screen name="PatientForm" component={PatientFormScreen} options={{ title: 'Patient details' }} />
          <Stack.Screen name="Patient" component={PatientProfileScreen} />
          <Stack.Screen name="Consultation" component={user.is_clinician ? ConsultationScreen : AccessDeniedScreen} />
          <Stack.Screen name="Billing" component={BillingScreen} />
          <Stack.Screen name="NewInvoice" component={NewInvoiceScreen} options={{ title: 'New bill' }} />
          <Stack.Screen name="Invoice" component={InvoiceScreen} options={{ title: 'Bill' }} />
          <Stack.Screen name="Finance" component={user.role === 'receptionist' ? AccessDeniedScreen : FinanceScreen} />
          <Stack.Screen name="Settings" component={SettingsScreen} />
          <Stack.Screen name="NotFound" component={NotFoundScreen} options={{ title: 'Not found' }} />
        </Stack.Navigator>
      </Shell>
    </NavigationContainer>
  );
}
