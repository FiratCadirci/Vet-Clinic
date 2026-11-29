/**
 * Ekranların kullandığı görünüm tipleri. Sunucu yanıtları (Api* tipleri, dosyanın sonunda) lib/mappers.ts'te bu
 * tiplere çevrilir; ekranlar sunucu sözleşmesinden bağımsızdır. Tarihler ISO string, tutarlar kuruş.
 */

export type Species = 'dog' | 'cat' | 'bird' | 'rabbit' | 'other';
export type Sex = 'male' | 'female' | 'unknown';
export type AppointmentStatus = 'requested' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface Branch {
  id: string;
  tenantId: string;
  name: string;
  address: string | null;
  phone: string | null;
}

export interface Clinic {
  tenantId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  branches: Branch[];
}

export interface PetSummary {
  id: string;
  tenantId: string;
  clinicName: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex;
  birthDate: string | null;
  microchipNo: string | null;
  allergies: string | null;
  deceased: boolean;
  nextVaccineAt: string | null;
}

export interface Prescription {
  examinationId: string;
  drugName: string;
  dosage: string;
  durationDays: number | null;
  instructions: string | null;
}

export interface Visit {
  id: string;
  date: string;
  branchName: string;
  vetName: string;
  complaint: string | null;
  diagnosis: string | null;
  treatmentPlan: string | null;
  procedures: string | null;
  weightKg: string | null;
  prescriptions: Prescription[];
}

export interface Vaccination {
  id: string;
  vaccineName: string;
  doseNumber: number;
  administeredAt: string;
  nextDueAt: string | null;
  branchName: string;
}

export interface PlannedDose {
  doseNumber: number;
  status: 'done' | 'planned' | 'overdue';
  plannedAt: string | null;
  administeredAt?: string;
  vaccinationId?: string;
}

export interface PetSchedule {
  petId: string;
  species: Species;
  birthDate: string | null;
  template: { id: string; name: string; approvedAt: string } | null;
  templatePendingApproval: boolean;
  items: {
    templateItemId: string;
    vaccineName: string;
    doseCount: number;
    doses: PlannedDose[];
    booster: { dueAt: string; overdue: boolean } | null;
    next: { doseNumber: number; dueAt: string | null; overdue: boolean; booster: boolean } | null;
  }[];
  otherVaccinations: {
    id: string;
    vaccineName: string;
    doseNumber: number;
    administeredAt: string;
    nextDueAt: string | null;
  }[];
  nextDue: { vaccineName: string; doseNumber: number; dueAt: string; overdue: boolean } | null;
}

export interface PetDetail {
  id: string;
  tenantId: string;
  clinicName: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex;
  birthDate: string | null;
  microchipNo: string | null;
  allergies: string | null;
  healthNotes: string | null;
  deceased: boolean;
  visits: Visit[];
  vaccinations: Vaccination[];
  schedule: PetSchedule;
}

export interface Appointment {
  id: string;
  tenantId: string;
  clinicName: string;
  branchName: string;
  branchPhone: string | null;
  vetName: string;
  serviceName: string;
  petId: string;
  petName: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  note: string | null;
  cancelReason: string | null;
}

export interface BookingOptions {
  branches: Branch[];
  vets: { id: string; fullName: string; branchId: string }[];
  services: { id: string; name: string; durationMinutes: number; priceKurus: number }[];
}

export interface Availability {
  durationMinutes: number;
  slots: { startsAt: string; endsAt: string; time: string }[];
}

export interface InvoiceSummary {
  id: string;
  number: string;
  clinicName: string;
  branchName: string;
  issuedAt: string | null;
  totalKurus: number;
  paidKurus: number;
  paymentStatus: PaymentStatus;
  petName: string | null;
}

export interface InvoiceDetail {
  sale: {
    id: string;
    number: string;
    issuedAt: string | null;
    paymentStatus: PaymentStatus;
    subtotalKurus: number;
    discountKurus: number;
    taxKurus: number;
    totalKurus: number;
    paidKurus: number;
  };
  clinicName: string;
  branchName: string;
  items: {
    description: string;
    quantity: number;
    unitPriceKurus: number;
    discountKurus: number;
    taxKurus: number;
    lineTotalKurus: number;
  }[];
}

export interface AppNotification {
  id: string;
  tenantId: string | null;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreference {
  type: string;
  label: string;
  inApp: boolean;
  email: boolean;
  push: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// Sunucu sözleşmesi: Spring Boot /api/portal/** (apps/api/.../portal/dto). Tarih-saat alanları "yyyy-MM-dd HH:mm"
// (Europe/Istanbul) ya da randevu/slotlarda ISO-8601 (+03:00); tarih alanları "yyyy-MM-dd"; tutarlar TL (numeric).
// ---------------------------------------------------------------------------------------------------------------

export interface ApiOwnerProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  organizations: { id: string; name: string }[];
}

export interface ApiOwnerAuth {
  tokenType: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  owner: ApiOwnerProfile;
}

export interface ApiBranch {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
}

export interface ApiClinic {
  organizationId: string;
  name: string;
  branches: ApiBranch[];
}

export interface ApiPet {
  id: string;
  organizationId: string;
  organizationName: string;
  name: string;
  speciesCode: string;
  speciesName: string;
  breed: string | null;
  sex: string;
  birthDate: string | null;
  microchipNo: string | null;
  allergies: string | null;
  deceased: boolean;
  nextVaccineAt: string | null;
}

export interface ApiVisit {
  id: string;
  date: string;
  clinicName: string | null;
  veterinarianName: string | null;
  complaint: string | null;
  diagnosis: string | null;
  treatmentPlan: string | null;
  weightKg: number | null;
  procedures: string[];
  medications: {
    name: string;
    dose: number | null;
    doseUnit: string | null;
    route: string | null;
    frequency: string | null;
    durationDays: number | null;
  }[];
}

export interface ApiVaccination {
  id: string;
  vaccineName: string;
  doseNumber: number | null;
  administeredAt: string;
  nextDueAt: string | null;
  clinicName: string | null;
}

export interface ApiVaccineSchedule {
  protocols: {
    protocolId: string;
    protocolName: string;
    doseCount: number;
    doses: {
      doseNumber: number;
      vaccineName: string;
      state: 'DONE' | 'PLANNED' | 'OVERDUE';
      plannedAt: string | null;
      administeredAt: string | null;
      vaccinationId: string | null;
    }[];
    next: { doseNumber: number; vaccineName: string; dueAt: string | null; overdue: boolean; booster: boolean } | null;
  }[];
  otherVaccines: {
    vaccinationId: string;
    vaccineName: string;
    doseCount: number;
    lastAdministeredAt: string;
    nextDueAt: string | null;
  }[];
  nextDue: { vaccineName: string; doseNumber: number; dueAt: string; overdue: boolean; booster: boolean } | null;
}

export interface ApiPetDetail {
  pet: ApiPet;
  visits: ApiVisit[];
  vaccinations: ApiVaccination[];
  schedule: ApiVaccineSchedule;
}

export interface ApiAppointment {
  id: string;
  appointmentNo: string;
  organizationId: string;
  organizationName: string;
  clinicId: string;
  clinicName: string | null;
  clinicPhone: string | null;
  animalId: string;
  animalName: string;
  veterinarianId: string | null;
  veterinarianName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
  note: string | null;
  cancellationReason: string | null;
  bookingChannel: string;
}

export interface ApiBookingOptions {
  organizationId: string;
  branches: ApiBranch[];
  services: { id: string; code: string; name: string; durationMinutes: number | null; price: number | null }[];
  veterinarians: { id: string; fullName: string; clinicId: string }[];
}

export interface ApiInvoiceSummary {
  id: string;
  organizationId: string;
  organizationName: string;
  invoiceNo: string;
  clinicName: string | null;
  issuedAt: string | null;
  status: string;
  animalName: string | null;
  currency: string;
  total: number;
  paid: number;
}

export interface ApiInvoiceDetail {
  invoice: ApiInvoiceSummary;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  lines: {
    description: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    lineTotal: number;
  }[];
}

export interface ApiNotification {
  id: string;
  organizationId: string;
  organizationName: string;
  type: string;
  title: string;
  body: string;
  animalId: string | null;
  appointmentId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ApiPage<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
}

export interface ApiPreference {
  type: string;
  label: string;
  channels: { channel: string; enabled: boolean }[];
}
