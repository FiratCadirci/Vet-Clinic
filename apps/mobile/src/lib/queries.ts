import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import {
  toAppointment,
  toBookingOptions,
  toClinic,
  toInvoiceDetail,
  toInvoiceSummary,
  toNotification,
  toPet,
  toPetDetail,
  toPreference,
  toPreferenceItems,
} from './mappers';
import type {
  ApiAppointment,
  ApiBookingOptions,
  ApiClinic,
  ApiInvoiceDetail,
  ApiInvoiceSummary,
  ApiNotification,
  ApiPage,
  ApiPet,
  ApiPetDetail,
  ApiPreference,
  AppNotification,
  Availability,
  NotificationPreference,
} from './types';

/** Hayvan sahibi portalı (/api/portal/**). Yanıtlar lib/mappers.ts ile ekran tiplerine çevrilir. */
export const keys = {
  pets: ['pets'] as const,
  pet: (id: string) => ['pets', id] as const,
  clinics: ['clinics'] as const,
  appointments: ['appointments'] as const,
  bookingOptions: (tenantId: string) => ['booking-options', tenantId] as const,
  availability: (q: AvailabilityQuery) => ['availability', q] as const,
  invoices: ['invoices'] as const,
  invoice: (id: string) => ['invoices', id] as const,
  notifications: ['notifications'] as const,
  preferences: ['notification-preferences'] as const,
};

export const usePets = () =>
  useQuery({
    queryKey: keys.pets,
    queryFn: async () => (await api.get<ApiPet[]>('/portal/pets')).map(toPet),
  });

export const usePet = (id: string) =>
  useQuery({
    queryKey: keys.pet(id),
    queryFn: async () => toPetDetail(await api.get<ApiPetDetail>(`/portal/pets/${id}`)),
    enabled: !!id,
  });

export const useClinics = () =>
  useQuery({
    queryKey: keys.clinics,
    queryFn: async () => (await api.get<ApiClinic[]>('/portal/clinics')).map(toClinic),
  });

export const useAppointments = () =>
  useQuery({
    queryKey: keys.appointments,
    queryFn: async () => (await api.get<ApiAppointment[]>('/portal/appointments')).map(toAppointment),
  });

/** tenantId = sahibin kayıtlı olduğu klinik (organizasyon). */
export const useBookingOptions = (tenantId: string | undefined) =>
  useQuery({
    queryKey: keys.bookingOptions(tenantId ?? ''),
    queryFn: async () =>
      toBookingOptions(await api.get<ApiBookingOptions>(`/portal/organizations/${tenantId}/booking-options`)),
    enabled: !!tenantId,
  });

export interface AvailabilityQuery {
  tenantId: string;
  branchId: string;
  vetId: string;
  serviceId: string;
  date: string;
}

export const useAvailability = (q: Partial<AvailabilityQuery>) => {
  const complete = !!(q.tenantId && q.branchId && q.vetId && q.serviceId && q.date);
  return useQuery({
    queryKey: keys.availability(q as AvailabilityQuery),
    queryFn: () =>
      api.get<Availability>('/portal/availability', {
        organizationId: q.tenantId,
        clinicId: q.branchId,
        veterinarianId: q.vetId,
        serviceId: q.serviceId,
        date: q.date,
      }),
    enabled: complete,
    staleTime: 0,
  });
};

export interface AppointmentRequest extends Omit<AvailabilityQuery, 'date'> {
  petId: string;
  startsAt: string;
  note?: string | null;
}

export function useRequestAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (dto: AppointmentRequest) =>
      toAppointment(
        await api.post<ApiAppointment>('/portal/appointments', {
          organizationId: dto.tenantId,
          clinicId: dto.branchId,
          veterinarianId: dto.vetId,
          serviceId: dto.serviceId,
          animalId: dto.petId,
          startsAt: dto.startsAt,
          note: dto.note ?? null,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.appointments }),
  });
}

export function useCancelAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/portal/appointments/${id}/cancel`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.appointments }),
  });
}

export const useInvoices = () =>
  useQuery({
    queryKey: keys.invoices,
    queryFn: async () => (await api.get<ApiInvoiceSummary[]>('/portal/invoices')).map(toInvoiceSummary),
  });

export const useInvoice = (id: string) =>
  useQuery({
    queryKey: keys.invoice(id),
    queryFn: async () => toInvoiceDetail(await api.get<ApiInvoiceDetail>(`/portal/invoices/${id}`)),
    enabled: !!id,
  });

/** Bildirimler (tüm kliniklerden birleşik): sekme rozeti için 60 sn'de bir yoklanır. */
export const useNotifications = () =>
  useQuery({
    queryKey: keys.notifications,
    queryFn: async (): Promise<{ items: AppNotification[]; unreadCount: number }> => {
      const [page, unread] = await Promise.all([
        api.get<ApiPage<ApiNotification>>('/portal/notifications', { size: 100 }),
        api.get<{ unreadCount: number }>('/portal/notifications/unread-count'),
      ]);
      return { items: page.content.map(toNotification), unreadCount: unread.unreadCount };
    },
    refetchInterval: 60_000,
  });

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.patch(`/portal/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.notifications }),
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/portal/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.notifications }),
  });
}

/** Önbellekte sunucu biçimi tutulur (türün desteklediği kanallar bilinsin); ekran görünüm tipini alır. */
export const usePreferences = () =>
  useQuery({
    queryKey: keys.preferences,
    queryFn: () => api.get<ApiPreference[]>('/portal/notifications/preferences'),
    select: (data): NotificationPreference[] => data.map(toPreference),
  });

export function useUpdatePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (preferences: Omit<NotificationPreference, 'label'>[]) =>
      api.put<ApiPreference[]>('/portal/notifications/preferences', {
        preferences: toPreferenceItems(preferences, qc.getQueryData<ApiPreference[]>(keys.preferences)),
      }),
    onMutate: async (next) => {
      await qc.cancelQueries({ queryKey: keys.preferences });
      const prev = qc.getQueryData<ApiPreference[]>(keys.preferences);
      const items = toPreferenceItems(next, prev);
      qc.setQueryData<ApiPreference[]>(keys.preferences, (old) =>
        old?.map((p) => ({
          ...p,
          channels: p.channels.map((c) => ({
            ...c,
            enabled: items.find((i) => i.type === p.type && i.channel === c.channel)?.enabled ?? c.enabled,
          })),
        })),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(keys.preferences, ctx?.prev),
    onSuccess: (data) => qc.setQueryData(keys.preferences, data),
  });
}
