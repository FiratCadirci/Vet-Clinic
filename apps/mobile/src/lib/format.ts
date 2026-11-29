import type { AppointmentStatus, PaymentStatus, Species } from './types';

const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
/** Kuruş (tam sayı) → "1.250,00 ₺" */
export const formatMoney = (kurus: number) => money.format(kurus / 100);

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

export const speciesLabel: Record<Species, string> = {
  dog: 'Köpek',
  cat: 'Kedi',
  bird: 'Kuş',
  rabbit: 'Tavşan',
  other: 'Diğer',
};

export const speciesEmoji: Record<Species, string> = {
  dog: '🐶',
  cat: '🐱',
  bird: '🐦',
  rabbit: '🐰',
  other: '🐾',
};

export const sexLabel = { male: 'Erkek', female: 'Dişi', unknown: 'Bilinmiyor' } as const;

export const appointmentStatus: Record<AppointmentStatus, { label: string; color: string }> = {
  requested: { label: 'Onay bekliyor', color: '#f08c00' },
  confirmed: { label: 'Onaylandı', color: '#0ca678' },
  completed: { label: 'Tamamlandı', color: '#1971c2' },
  cancelled: { label: 'İptal edildi', color: '#868e96' },
  no_show: { label: 'Gelinmedi', color: '#e03131' },
};

export const paymentStatus: Record<PaymentStatus, { label: string; color: string }> = {
  unpaid: { label: 'Ödenmedi', color: '#e03131' },
  partial: { label: 'Kısmen ödendi', color: '#f08c00' },
  paid: { label: 'Ödendi', color: '#0ca678' },
};

/** Doğum tarihinden yaş: "2 yaş", "5 aylık". */
export function ageLabel(birthDate: string | null): string | null {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T00:00:00`);
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth();
  if (now.getDate() < b.getDate()) months--;
  if (months < 0) return null;
  if (months < 12) return months === 0 ? 'Yeni doğan' : `${months} aylık`;
  return `${Math.floor(months / 12)} yaş`;
}

const DAY_MS = 86_400_000;
/** Aşı tarihi durumu: geçmişse "gecikti", 30 gün içindeyse "yaklaşıyor". */
export function dueState(iso: string | null | undefined): 'overdue' | 'soon' | 'later' | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  if (diff < 0) return 'overdue';
  if (diff <= 30 * DAY_MS) return 'soon';
  return 'later';
}

/**
 * Klinik takvimi Europe/Istanbul (UTC+3, yaz saati yok). Uygunluk sorgusu klinik yerel günüyle yapılır;
 * telefonun saat dilimi farklı olsa bile doğru gün gönderilsin diye sabit ofsetle hesaplanır.
 */
const CLINIC_OFFSET_MS = 3 * 60 * 60 * 1000;
export function clinicDays(count: number): { date: string; weekday: string; day: number; month: string }[] {
  const base = new Date(Date.now() + CLINIC_OFFSET_MS);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + i));
    return {
      date: d.toISOString().slice(0, 10),
      weekday: i === 0 ? 'Bugün' : d.toLocaleDateString('tr-TR', { weekday: 'short', timeZone: 'UTC' }),
      day: d.getUTCDate(),
      month: d.toLocaleDateString('tr-TR', { month: 'short', timeZone: 'UTC' }),
    };
  });
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
