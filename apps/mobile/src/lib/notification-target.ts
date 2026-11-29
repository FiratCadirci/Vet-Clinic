import { router } from 'expo-router';

/**
 * Bildirimin ilgili ekranı: fatura → fatura sayfası, randevu → Randevular, aşı/hasta → hayvan profili.
 * Hem uygulama içi listede hem push bildirimine dokununca kullanılır; sunucu hayvanı `animalId` ile gönderir.
 */
export function openNotificationTarget(data: Record<string, unknown> | null | undefined) {
  const d = data ?? {};
  if (typeof d.saleId === 'string') router.push({ pathname: '/invoices/[id]', params: { id: d.saleId } });
  else if (typeof d.appointmentId === 'string') router.navigate('/appointments');
  else if (typeof d.animalId === 'string') router.push({ pathname: '/pets/[id]', params: { id: d.animalId } });
  else if (typeof d.petId === 'string') router.push({ pathname: '/pets/[id]', params: { id: d.petId } });
}
