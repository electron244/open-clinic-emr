export type Role = 'owner' | 'doctor' | 'receptionist';

export interface User {
  id: string; email: string; full_name: string; role: Role; practices: boolean; is_clinician: boolean;
  specialization: string; registration_no: string; fee: number | null; is_active: boolean;
  must_change_password: boolean; created_at: string;
}
export interface Clinic {
  id: string; name: string; address: string; phone: string; email: string; registration_no: string; currency: string;
  timezone: string; token_prefix: string; default_fee: number; reception_discount_pct: number; receipt_footer: string;
}
export interface Session { user: User; clinic: Clinic; expires_at: string; has_pin: boolean; demo_mode: boolean }
export interface Doctor { id: string; full_name: string; specialization: string; fee: number | null }

export interface Page<T> { items: T[]; total: number; page: number; page_size: number }

export type Sex = 'female' | 'male' | 'other';
export interface PatientSummary {
  id: string; code: string; full_name: string; date_of_birth: string; sex: Sex; phone: string; archived_at: string | null;
}
export interface ClinicalProfile { blood_group: string; allergies: string; chronic_conditions: string; medical_history: string }
export interface Patient extends PatientSummary {
  email: string; address: string; emergency_name: string; emergency_phone: string; created_at: string; updated_at: string;
  clinical: ClinicalProfile | null;
}
export type PatientInput = Pick<Patient, 'full_name' | 'date_of_birth' | 'sex' | 'phone' | 'email' | 'address' | 'emergency_name' | 'emergency_phone'> & {
  clinical?: ClinicalProfile; confirm_duplicate?: boolean;
};

export type AppointmentStatus = 'scheduled' | 'checked_in' | 'completed' | 'cancelled' | 'no_show';
export interface Appointment {
  id: string; patient: PatientSummary; doctor: Doctor; starts_at: string; duration_min: number; reason: string;
  status: AppointmentStatus; cancel_reason: string;
}

export type VisitStatus = 'waiting' | 'in_consultation' | 'completed' | 'cancelled';
export type InvoiceStatus = 'pending' | 'partially_paid' | 'paid' | 'void';
export interface Visit {
  id: string; token: string; token_number: number; queue_date: string; status: VisitStatus; priority: boolean; reason: string;
  cancel_reason: string; position: number | null; checked_in_at: string; started_at: string | null; completed_at: string | null;
  appointment_id: string | null; patient: PatientSummary; doctor: Doctor; consultation_id: string | null;
  invoice_id: string | null; invoice_status: InvoiceStatus | null;
}
export interface PatientVisits {
  visits: { id: string; date: string; token: string; status: VisitStatus; doctor: string; reason: string }[];
  appointments: { id: string; starts_at: string; status: AppointmentStatus; doctor: string; reason: string }[];
}

export interface Vitals {
  bp_systolic: number | null; bp_diastolic: number | null; pulse: number | null; respiratory_rate: number | null;
  temperature: number | null; temperature_unit: 'C' | 'F'; spo2: number | null; glucose: number | null;
  glucose_unit: 'mg/dL' | 'mmol/L'; glucose_context: '' | 'fasting' | 'post_meal' | 'random';
  weight_kg: number | null; height_cm: number | null;
}
export interface RxItem {
  medicine: string; strength: string; form: string; dose: string; frequency: string; duration: string; instructions: string;
}
export interface Prescription { id: string; number: string | null; issued_at: string | null; notes: string; items: RxItem[] }
export interface Consultation {
  id: string; visit_id: string; token: string; status: 'draft' | 'completed'; version: number; patient: Patient; doctor: Doctor;
  doctor_registration_no: string; chief_complaint: string; notes: string; assessment: string; plan: string;
  follow_up_date: string | null; follow_up_advice: string; vitals: Vitals; prescription: Prescription | null;
  warnings: string[]; can_edit: boolean; started_at: string; updated_at: string; completed_at: string | null;
}
export interface ConsultationInput {
  version: number; chief_complaint: string; notes: string; assessment: string; plan: string; follow_up_date: string | null;
  follow_up_advice: string; vitals: Vitals; prescription: { items: RxItem[]; notes: string };
}
export interface HistoryEntry {
  id: string; status: string; doctor: string; started_at: string; chief_complaint: string; assessment: string; plan: string;
  follow_up_date: string | null; vitals: Vitals; medicines: string[];
}
export interface Revision {
  version: number; reason: string; changed_by: string; created_at: string;
  snapshot: Partial<Pick<Consultation, 'chief_complaint' | 'notes' | 'assessment' | 'plan'>>;
}

export interface Service { id: string; name: string; price: number; is_active: boolean }
export type PayMethod = 'cash' | 'card' | 'upi';
export interface Payment {
  id: string; amount: number; method: PayMethod; reference: string; receipt_number: string; recorded_by: string;
  created_at: string; voided_at: string | null; void_reason: string;
}
export interface InvoiceSummary {
  id: string; number: string; status: InvoiceStatus; patient: PatientSummary; subtotal: number; discount: number; total: number;
  paid: number; balance: number; created_at: string;
}
export interface Invoice extends InvoiceSummary {
  visit_id: string | null; doctor_name: string | null; discount_reason: string; void_reason: string; payments: Payment[];
  items: { description: string; quantity: number; unit_price: number; amount: number }[];
}
export type InvoiceItemInput = { service_id: string; quantity: number } | { description: string; unit_price: number; quantity: number };

export interface Dashboard {
  date: string; waiting: number; in_consultation: number; completed: number; appointments_left: number; patients: number;
  collected_today: number; outstanding: number;
}
export interface Summary {
  start: string; end: string; scope: 'clinic' | 'own_visits'; invoice_count: number; gross: number; discounts: number;
  billed: number; collected: number; collected_by_method: Partial<Record<PayMethod, number>>; outstanding_in_period: number;
  outstanding_total: number; days: { date: string; billed: number; collected: number; expenses: number }[];
  expenses?: number; expenses_by_category?: Record<string, number>; profit?: number; net_cash?: number;
}
export interface Expense {
  id: string; category: string; description: string; vendor: string; amount: number; method: string; spent_on: string;
  voided_at: string | null; void_reason: string;
}
export interface AssetInput {
  name: string; category: string; serial_no: string; purchased_on: string; cost: number; salvage_value: number;
  useful_life_years: number; disposed_on: string | null;
}
export interface Asset extends AssetInput { id: string; book_value: number }
export interface AuditEvent {
  id: string; action: string; entity_type: string; entity_id: string; detail: Record<string, unknown>; actor: string | null;
  created_at: string;
}
