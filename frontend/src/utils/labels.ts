import type { AppointmentStatus, InvoiceStatus, Role, Sex, VisitStatus } from '@/types';

export const roleName: Record<Role, string> = { owner: 'Clinic owner', doctor: 'Doctor', receptionist: 'Receptionist' };
export const sexName: Record<Sex, string> = { female: 'Female', male: 'Male', other: 'Other' };
export const visitStatus: Record<VisitStatus, string> = {
  waiting: 'Waiting', in_consultation: 'With doctor', completed: 'Completed', cancelled: 'Cancelled',
};
export const appointmentStatus: Record<AppointmentStatus, string> = {
  scheduled: 'Scheduled', checked_in: 'Checked in', completed: 'Completed', cancelled: 'Cancelled', no_show: 'Missed',
};
export const invoiceStatus: Record<InvoiceStatus, string> = {
  pending: 'Pending', partially_paid: 'Partly paid', paid: 'Paid', void: 'Void',
};
export const methodName: Record<string, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };
export const expenseCategories = ['rent', 'salaries', 'supplies', 'utilities', 'equipment', 'maintenance', 'marketing', 'other'] as const;
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
export const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
