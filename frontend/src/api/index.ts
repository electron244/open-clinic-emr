/** Every call the app makes, typed, in one place. */
import type {
  Appointment, Asset, AssetInput, AuditEvent, Clinic, Consultation, ConsultationInput, Dashboard, Doctor, Expense, HistoryEntry,
  Invoice, InvoiceItemInput, InvoiceSummary, Page, Patient, PatientInput, PatientSummary, PatientVisits, PayMethod, Revision,
  Role, Service, Session, Summary, User, Visit,
} from '@/types';

import { request } from './client';

const get = <T>(p: string, q?: Parameters<typeof request>[3]) => request<T>('GET', p, undefined, q);
const post = <T>(p: string, b?: unknown, q?: Parameters<typeof request>[3]) => request<T>('POST', p, b, q);
const put = <T>(p: string, b: unknown) => request<T>('PUT', p, b);
const patch = <T>(p: string, b: unknown) => request<T>('PATCH', p, b);

type SignedIn = Session & { token: string };
export interface StaffInput {
  email: string; full_name: string; role: Role; practices: boolean; specialization: string; registration_no: string; fee: number | null;
}

export const api = {
  setupStatus: () => get<{ setup_required: boolean; demo_mode: boolean }>('/setup'),
  setup: (b: Record<string, unknown>) => post<SignedIn>('/setup', b),
  login: (email: string, password: string) => post<SignedIn>('/auth/login', { email, password }),
  demoLogin: (role: Role) => post<SignedIn>(`/demo/login/${role}`),
  me: () => get<Session>('/auth/me'),
  logout: () => post<void>('/auth/logout'),
  changePassword: (current_password: string, new_password: string) => post<void>('/auth/password', { current_password, new_password }),
  setPin: (password: string, pin: string) => put<void>('/auth/pin', { password, pin }),
  verifyPin: (pin: string) => post<void>('/auth/pin/verify', { pin }),

  saveClinic: (b: Omit<Clinic, 'id' | 'currency'>) => put<Clinic>('/clinic', b),
  doctors: () => get<Doctor[]>('/doctors'),
  staff: () => get<User[]>('/staff'),
  addStaff: (b: StaffInput) => post<{ user: User; temporary_password: string }>('/staff', b),
  updateStaff: (id: string, b: Partial<Omit<StaffInput, 'email'>> & { is_active?: boolean }) => patch<User>(`/staff/${id}`, b),
  resetPassword: (id: string) => post<{ user: User; temporary_password: string }>(`/staff/${id}/reset-password`),
  services: (include_inactive = false) => get<Service[]>('/services', { include_inactive }),
  saveService: (b: Omit<Service, 'id'>, id?: string) => (id ? put<Service>(`/services/${id}`, b) : post<Service>('/services', b)),
  audit: (page: number) => get<Page<AuditEvent>>('/audit', { page }),

  patients: (q: { q?: string; sex?: string; archived?: boolean; seen_by_me?: boolean; page?: number; page_size?: number }) =>
    get<Page<PatientSummary>>('/patients', q),
  patient: (id: string) => get<Patient>(`/patients/${id}`),
  savePatient: (b: PatientInput, id?: string) => (id ? put<Patient>(`/patients/${id}`, b) : post<Patient>('/patients', b)),
  archivePatient: (id: string, reason: string) => post<Patient>(`/patients/${id}/archive`, { reason }),
  restorePatient: (id: string) => post<Patient>(`/patients/${id}/restore`),
  patientVisits: (id: string) => get<PatientVisits>(`/patients/${id}/visits`),
  patientHistory: (id: string) => get<HistoryEntry[]>(`/patients/${id}/consultations`),

  appointments: (day: string, doctor_id?: string) => get<Appointment[]>('/appointments', { day, doctor_id }),
  book: (b: { patient_id: string; doctor_id: string; starts_at: string; duration_min: number; reason: string }) => post<Appointment>('/appointments', b),
  reschedule: (id: string, b: { doctor_id?: string; starts_at?: string; duration_min?: number; reason?: string }) => patch<Appointment>(`/appointments/${id}`, b),
  cancelAppointment: (id: string, reason: string) => post<Appointment>(`/appointments/${id}/cancel`, { reason }),
  noShow: (id: string) => post<Appointment>(`/appointments/${id}/no-show`),

  queue: (q: { doctor_id?: string; q?: string; status?: string } = {}) => get<Visit[]>('/queue', q),
  checkIn: (b: { patient_id: string; doctor_id: string; appointment_id?: string; reason: string; priority: boolean }) => post<Visit>('/queue', b),
  callNext: (doctor_id: string) => post<Visit>('/queue/next', undefined, { doctor_id }),
  callIn: (id: string) => post<Visit>(`/queue/${id}/start`),
  returnToWaiting: (id: string) => post<Visit>(`/queue/${id}/return`),
  correctVisit: (id: string, b: { doctor_id?: string; reason?: string; priority?: boolean }) => patch<Visit>(`/queue/${id}`, b),
  cancelVisit: (id: string, reason: string) => post<Visit>(`/queue/${id}/cancel`, { reason }),

  consultation: (id: string) => get<Consultation>(`/consultations/${id}`),
  saveConsultation: (id: string, b: ConsultationInput) => put<Consultation>(`/consultations/${id}`, b),
  completeConsultation: (id: string, b: ConsultationInput) => post<Consultation>(`/consultations/${id}/complete`, b),
  amendConsultation: (id: string, b: ConsultationInput & { reason: string }) => post<Consultation>(`/consultations/${id}/amend`, b),
  revisions: (id: string) => get<Revision[]>(`/consultations/${id}/revisions`),

  invoices: (q: { q?: string; status?: string; patient_id?: string; page?: number }) => get<Page<InvoiceSummary>>('/invoices', q),
  invoice: (id: string) => get<Invoice>(`/invoices/${id}`),
  createInvoice: (b: { patient_id: string; visit_id?: string; items: InvoiceItemInput[]; discount: number; discount_reason: string; idempotency_key: string }) =>
    post<Invoice>('/invoices', b),
  pay: (id: string, b: { amount: number; method: PayMethod; reference: string; idempotency_key: string }) => post<Invoice>(`/invoices/${id}/payments`, b),
  voidPayment: (id: string, paymentId: string, reason: string) => post<Invoice>(`/invoices/${id}/payments/${paymentId}/void`, { reason }),
  voidInvoice: (id: string, reason: string) => post<Invoice>(`/invoices/${id}/void`, { reason }),

  dashboard: () => get<Dashboard>('/dashboard'),
  summary: (start: string, end: string) => get<Summary>('/finance/summary', { start, end }),
  expenses: (q: { start?: string; end?: string; category?: string; page?: number }) => get<Page<Expense>>('/expenses', q),
  addExpense: (b: { category: string; description: string; vendor: string; amount: number; method: string; spent_on: string; idempotency_key: string }) =>
    post<Expense>('/expenses', b),
  voidExpense: (id: string, reason: string) => post<Expense>(`/expenses/${id}/void`, { reason }),
  assets: () => get<Asset[]>('/assets'),
  saveAsset: (b: AssetInput, id?: string) => (id ? put<Asset>(`/assets/${id}`, b) : post<Asset>('/assets', b)),
};
