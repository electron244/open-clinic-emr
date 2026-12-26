import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type Routes = {
  Home: undefined;
  Queue: undefined;
  Appointments: undefined;
  Patients: undefined;
  PatientForm: { id?: string } | undefined;
  Patient: { id: string };
  Consultation: { id: string };
  Billing: undefined;
  NewInvoice: { patientId?: string; visitId?: string } | undefined;
  Invoice: { id: string };
  Finance: undefined;
  Settings: undefined;
  Denied: undefined;
  NotFound: undefined;
};
export type ScreenProps<R extends keyof Routes> = NativeStackScreenProps<Routes, R>;
export type Section = 'Home' | 'Queue' | 'Appointments' | 'Patients' | 'Billing' | 'Finance' | 'Settings';
