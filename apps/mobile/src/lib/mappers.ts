import type {
  ApiAppointment,
  ApiBookingOptions,
  ApiBranch,
  ApiClinic,
  ApiInvoiceDetail,
  ApiInvoiceSummary,
  ApiNotification,
  ApiPet,
  ApiPetDetail,
  ApiPreference,
  ApiVaccination,
  ApiVaccineSchedule,
  ApiVisit,
  AppNotification,
  Appointment,
  AppointmentStatus,
  BookingOptions,
  Branch,
  Clinic,
  InvoiceDetail,
  InvoiceSummary,
  NotificationPreference,
  PaymentStatus,
  PetDetail,
  PetSchedule,
  PetSummary,
  Sex,
  Species,
  Vaccination,
  Visit,
} from './types';

/**
 * ADAPTER: Spring Boot portal sözleşmesini ekranların görünüm tiplerine çevirir. Ekranlar (ve Türkçe metinleri)
 * değişmeden kalır; sunucu alan adları, büyük harfli durum kodları, TL tutarlar ve "yyyy-MM-dd HH:mm" tarihleri
 * yalnızca burada bilinir.
 */

/** "2026-05-07 14:30" (Europe/Istanbul, UTC+3 sabit) → ISO; ISO ve yalnız tarih değerleri olduğu gibi kalır. */
export function toIso(value: string): string;
export function toIso(value: string | null | undefined): string | null;
export function toIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(value);
  return m ? `${m[1]}T${m[2]}:00+03:00` : value;
}

/** TL (numeric) → kuruş. */
export const kurus = (amount: number | null | undefined) => Math.round((amount ?? 0) * 100);

const SPECIES: Record<string, Species> = { DOG: 'dog', CAT: 'cat', BIRD: 'bird', RABBIT: 'rabbit' };
const species = (code: string): Species => SPECIES[code] ?? 'other';
const sex = (value: string): Sex => (value === 'MALE' ? 'male' : value === 'FEMALE' ? 'female' : 'unknown');

/** Kabul edilmiş/işlemdeki randevular "onaylı" görünür; iptal edilemezse sunucu gerekçesini döner. */
const APPOINTMENT_STATUS: Record<string, AppointmentStatus> = {
  REQUESTED: 'requested',
  BOOKED: 'confirmed',
  CONFIRMED: 'confirmed',
  CHECKED_IN: 'confirmed',
  IN_PROGRESS: 'confirmed',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  NO_SHOW: 'no_show',
};

const NOTIFICATION_TYPE: Record<string, string> = {
  APPOINTMENT_CONFIRMED: 'appointment.confirmed',
  APPOINTMENT_CANCELLED: 'appointment.cancelled',
  APPOINTMENT_RESCHEDULED: 'appointment.rescheduled',
  VACCINE_RECORDED: 'vaccination.recorded',
  VACCINE_DUE: 'vaccine.due',
};

function paymentStatus(inv: ApiInvoiceSummary): PaymentStatus {
  if (inv.status === 'PAID' || (inv.total > 0 && inv.paid >= inv.total)) return 'paid';
  if (inv.status === 'PARTIALLY_PAID' || inv.paid > 0) return 'partial';
  return 'unpaid';
}

export function toBranch(b: ApiBranch, organizationId: string): Branch {
  return { id: b.id, tenantId: organizationId, name: b.name, address: b.address, phone: b.phone };
}

export function toClinic(c: ApiClinic): Clinic {
  return {
    tenantId: c.organizationId,
    name: c.name,
    phone: null,
    email: null,
    address: null,
    branches: c.branches.map((b) => toBranch(b, c.organizationId)),
  };
}

export function toPet(p: ApiPet): PetSummary {
  return {
    id: p.id,
    tenantId: p.organizationId,
    clinicName: p.organizationName,
    name: p.name,
    species: species(p.speciesCode),
    breed: p.breed,
    sex: sex(p.sex),
    birthDate: p.birthDate,
    microchipNo: p.microchipNo,
    allergies: p.allergies,
    deceased: p.deceased,
    nextVaccineAt: p.nextVaccineAt,
  };
}

function toVisit(v: ApiVisit): Visit {
  return {
    id: v.id,
    date: toIso(v.date),
    branchName: v.clinicName ?? '',
    vetName: v.veterinarianName ?? '',
    complaint: v.complaint,
    diagnosis: v.diagnosis,
    treatmentPlan: v.treatmentPlan,
    procedures: v.procedures.length ? v.procedures.join(', ') : null,
    weightKg: v.weightKg == null ? null : String(v.weightKg),
    prescriptions: v.medications.map((m) => ({
      examinationId: v.id,
      drugName: m.name,
      dosage: [m.dose != null ? `${m.dose} ${m.doseUnit ?? ''}`.trim() : null, m.frequency, m.route]
        .filter(Boolean)
        .join(' · '),
      durationDays: m.durationDays,
      instructions: null,
    })),
  };
}

/** Protokol dışı aşılarda doz numarası, aynı aşının kaçıncı uygulaması olduğundan çıkarılır. */
function toVaccinations(list: ApiVaccination[]): Vaccination[] {
  const chronological = [...list].sort((a, b) => a.administeredAt.localeCompare(b.administeredAt));
  const counts = new Map<string, number>();
  const doseOf = new Map<string, number>();
  for (const v of chronological) {
    const key = v.vaccineName.toLocaleLowerCase('tr-TR');
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    doseOf.set(v.id, v.doseNumber ?? n);
  }
  return list.map((v) => ({
    id: v.id,
    vaccineName: v.vaccineName,
    doseNumber: doseOf.get(v.id) ?? 1,
    administeredAt: toIso(v.administeredAt),
    nextDueAt: v.nextDueAt,
    branchName: v.clinicName ?? '',
  }));
}

function toSchedule(s: ApiVaccineSchedule, pet: ApiPet): PetSchedule {
  const first = s.protocols[0];
  return {
    petId: pet.id,
    species: species(pet.speciesCode),
    birthDate: pet.birthDate,
    template: first ? { id: first.protocolId, name: first.protocolName, approvedAt: '' } : null,
    templatePendingApproval: false,
    items: s.protocols.map((p) => ({
      templateItemId: p.protocolId,
      vaccineName: p.protocolName,
      doseCount: p.doseCount,
      doses: p.doses.map((d) => ({
        doseNumber: d.doseNumber,
        status: d.state === 'DONE' ? ('done' as const) : d.state === 'OVERDUE' ? ('overdue' as const) : ('planned' as const),
        plannedAt: d.plannedAt,
        administeredAt: d.administeredAt ? toIso(d.administeredAt) : undefined,
        vaccinationId: d.vaccinationId ?? undefined,
      })),
      booster: p.next?.booster && p.next.dueAt ? { dueAt: p.next.dueAt, overdue: p.next.overdue } : null,
      next: p.next
        ? { doseNumber: p.next.doseNumber, dueAt: p.next.dueAt, overdue: p.next.overdue, booster: p.next.booster }
        : null,
    })),
    otherVaccinations: s.otherVaccines.map((o) => ({
      id: o.vaccinationId,
      vaccineName: o.vaccineName,
      doseNumber: o.doseCount,
      administeredAt: toIso(o.lastAdministeredAt),
      nextDueAt: o.nextDueAt,
    })),
    nextDue: s.nextDue
      ? { vaccineName: s.nextDue.vaccineName, doseNumber: s.nextDue.doseNumber, dueAt: s.nextDue.dueAt, overdue: s.nextDue.overdue }
      : null,
  };
}

export function toPetDetail(d: ApiPetDetail): PetDetail {
  return {
    ...toPet(d.pet),
    healthNotes: null,
    visits: d.visits.map(toVisit),
    vaccinations: toVaccinations(d.vaccinations),
    schedule: toSchedule(d.schedule, d.pet),
  };
}

export function toAppointment(a: ApiAppointment): Appointment {
  return {
    id: a.id,
    tenantId: a.organizationId,
    clinicName: a.organizationName,
    branchName: a.clinicName ?? '',
    branchPhone: a.clinicPhone,
    vetName: a.veterinarianName ?? '',
    serviceName: a.serviceName ?? '',
    petId: a.animalId,
    petName: a.animalName,
    startsAt: toIso(a.startsAt),
    endsAt: toIso(a.endsAt),
    status: APPOINTMENT_STATUS[a.status] ?? 'confirmed',
    note: a.note,
    cancelReason: a.cancellationReason,
  };
}

export function toBookingOptions(o: ApiBookingOptions): BookingOptions {
  return {
    branches: o.branches.map((b) => toBranch(b, o.organizationId)),
    vets: o.veterinarians.map((v) => ({ id: v.id, fullName: v.fullName, branchId: v.clinicId })),
    services: o.services.map((s) => ({
      id: s.id,
      name: s.name,
      durationMinutes: s.durationMinutes ?? 0,
      priceKurus: kurus(s.price),
    })),
  };
}

export function toInvoiceSummary(i: ApiInvoiceSummary): InvoiceSummary {
  return {
    id: i.id,
    number: i.invoiceNo,
    clinicName: i.organizationName,
    branchName: i.clinicName ?? '',
    issuedAt: toIso(i.issuedAt),
    totalKurus: kurus(i.total),
    paidKurus: kurus(i.paid),
    paymentStatus: paymentStatus(i),
    petName: i.animalName,
  };
}

export function toInvoiceDetail(d: ApiInvoiceDetail): InvoiceDetail {
  const i = d.invoice;
  return {
    sale: {
      id: i.id,
      number: i.invoiceNo,
      issuedAt: toIso(i.issuedAt),
      paymentStatus: paymentStatus(i),
      subtotalKurus: kurus(d.subtotal),
      discountKurus: kurus(d.discountTotal),
      taxKurus: kurus(d.taxTotal),
      totalKurus: kurus(i.total),
      paidKurus: kurus(i.paid),
    },
    clinicName: i.organizationName,
    branchName: i.clinicName ?? '',
    items: d.lines.map((l) => ({
      description: l.description,
      quantity: Number(l.quantity),
      unitPriceKurus: kurus(l.unitPrice),
      discountKurus: kurus(l.discountAmount),
      taxKurus: kurus(l.taxAmount),
      lineTotalKurus: kurus(l.lineTotal),
    })),
  };
}

export function toNotification(n: ApiNotification): AppNotification {
  return {
    id: n.id,
    tenantId: n.organizationId,
    type: NOTIFICATION_TYPE[n.type] ?? n.type.toLowerCase(),
    title: n.title,
    body: n.body,
    data: { appointmentId: n.appointmentId ?? undefined, animalId: n.animalId ?? undefined },
    readAt: toIso(n.readAt),
    createdAt: toIso(n.createdAt),
  };
}

const enabled = (p: ApiPreference, channel: string) => p.channels.find((c) => c.channel === channel)?.enabled ?? false;

export function toPreference(p: ApiPreference): NotificationPreference {
  return { type: p.type, label: p.label, inApp: enabled(p, 'IN_APP'), email: enabled(p, 'EMAIL'), push: enabled(p, 'PUSH') };
}

/** Görünüm tercihleri → sunucunun tür × kanal kalemleri; türün desteklemediği kanal gönderilmez. */
export function toPreferenceItems(
  next: Omit<NotificationPreference, 'label'>[],
  known: ApiPreference[] | undefined,
): { type: string; channel: string; enabled: boolean }[] {
  return next.flatMap((p) => {
    const supported = new Set(known?.find((k) => k.type === p.type)?.channels.map((c) => c.channel) ?? ['IN_APP', 'EMAIL', 'PUSH']);
    return (
      [
        ['IN_APP', p.inApp],
        ['EMAIL', p.email],
        ['PUSH', p.push],
      ] as const
    )
      .filter(([channel]) => supported.has(channel))
      .map(([channel, value]) => ({ type: p.type, channel, enabled: value }));
  });
}
