package org.codeflow.veterineryproject.portal.service;

import jakarta.persistence.EntityNotFoundException;
import org.codeflow.veterineryproject.common.pagination.PageResponse;
import org.codeflow.veterineryproject.notification.dto.MarkAllReadResponse;
import org.codeflow.veterineryproject.notification.dto.NotificationResponse;
import org.codeflow.veterineryproject.notification.dto.PreferenceResponse;
import org.codeflow.veterineryproject.notification.dto.RegisterPushDeviceRequest;
import org.codeflow.veterineryproject.notification.dto.UnreadCountResponse;
import org.codeflow.veterineryproject.notification.dto.UpdatePreferencesRequest;
import org.codeflow.veterineryproject.notification.service.NotificationInboxService;
import org.codeflow.veterineryproject.notification.service.NotificationPreferenceService;
import org.codeflow.veterineryproject.notification.service.PushDeviceService;
import org.codeflow.veterineryproject.portal.dto.PortalNotificationResponse;
import org.codeflow.veterineryproject.portal.model.OwnerLink;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Sahibin bildirimleri (FG-I1, FG-I2): bildirim modülünün gelen kutusu, tercih ve push cihazı servisleri her bağlı
 * organizasyonda, oradaki app_user bağlamında çağrılır ve sonuçlar birleştirilir. Tercih değişikliği ve cihaz
 * kaydı tüm organizasyonlara uygulanır (tek hesap, tek ayar).
 */
@Service
public class PortalNotificationService {

    private static final int MAX_PAGE_SIZE = 100;

    private final OwnerOrganizations organizations;
    private final NotificationInboxService inbox;
    private final NotificationPreferenceService preferences;
    private final PushDeviceService devices;

    public PortalNotificationService(OwnerOrganizations organizations, NotificationInboxService inbox,
                                     NotificationPreferenceService preferences, PushDeviceService devices) {
        this.organizations = organizations;
        this.inbox = inbox;
        this.preferences = preferences;
        this.devices = devices;
    }

    /** Organizasyonların gelen kutuları zamana göre birleştirilip sayfalanır (yeniden eskiye). */
    public PageResponse<PortalNotificationResponse> list(UUID ownerAccountId, boolean unreadOnly, int page, int size) {
        int resolvedPage = Math.max(page, 0);
        int resolvedSize = size <= 0 ? 20 : Math.min(size, MAX_PAGE_SIZE);
        int window = (resolvedPage + 1) * resolvedSize;
        List<PortalNotificationResponse> merged = new ArrayList<>();
        long total = 0;
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            PageResponse<NotificationResponse> part =
                    organizations.read(link, () -> inbox.list(unreadOnly, 0, window));
            total += part.totalElements();
            part.content().forEach(n -> merged.add(PortalNotificationResponse.of(link.organizationId(), link.organizationName(), n)));
        }
        List<PortalNotificationResponse> content = merged.stream()
                .sorted(Comparator.comparing(PortalNotificationResponse::createdAt).reversed()
                        .thenComparing(PortalNotificationResponse::id))
                .skip((long) resolvedPage * resolvedSize).limit(resolvedSize).toList();
        int totalPages = (int) Math.ceil(total / (double) resolvedSize);
        return new PageResponse<>(content, resolvedPage, resolvedSize, total, totalPages, resolvedPage == 0,
                resolvedPage + 1 >= totalPages);
    }

    public UnreadCountResponse unreadCount(UUID ownerAccountId) {
        long count = 0;
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            count += organizations.read(link, inbox::unreadCount).unreadCount();
        }
        return new UnreadCountResponse(count);
    }

    /** Başkasının bildirimi hiçbir organizasyonda bulunmaz → 404. */
    public PortalNotificationResponse markRead(UUID ownerAccountId, UUID notificationId) {
        return organizations.findInAny(ownerAccountId, true, link -> Optional.of(PortalNotificationResponse.of(
                link.organizationId(), link.organizationName(), inbox.markRead(notificationId))), "Bildirim bulunamadı.");
    }

    public MarkAllReadResponse markAllRead(UUID ownerAccountId) {
        int updated = 0;
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            updated += organizations.write(link, inbox::markAllRead).updated();
        }
        return new MarkAllReadResponse(updated);
    }

    /** Birleşik tercih: bir kanal ancak tüm organizasyonlarda açıksa açık görünür. */
    public List<PreferenceResponse> preferences(UUID ownerAccountId) {
        Map<String, PreferenceResponse> merged = new LinkedHashMap<>();
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            for (PreferenceResponse p : organizations.read(link, preferences::list)) {
                merged.merge(p.type(), p, PortalNotificationService::and);
            }
        }
        return new ArrayList<>(merged.values());
    }

    public List<PreferenceResponse> updatePreferences(UUID ownerAccountId, UpdatePreferencesRequest request) {
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            organizations.write(link, () -> preferences.update(request));
        }
        return preferences(ownerAccountId);
    }

    /** Cihaz her bağlı organizasyondaki kullanıcıya kaydedilir; hangi klinik bildirim gönderirse göndersin push gelir. */
    public void registerDevice(UUID ownerAccountId, RegisterPushDeviceRequest request) {
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            organizations.write(link, () -> devices.register(request));
        }
    }

    /** Hiçbir organizasyonda bu hesaba ait değilse 404. */
    public void unregisterDevice(UUID ownerAccountId, String expoPushToken) {
        boolean removed = false;
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            try {
                organizations.write(link, () -> {
                    devices.unregister(expoPushToken);
                    return Boolean.TRUE;
                });
                removed = true;
            } catch (EntityNotFoundException notInThisOrganization) {
                // bu organizasyonda kayıtlı değil
            }
        }
        if (!removed) {
            throw new EntityNotFoundException("Cihaz bulunamadı.");
        }
    }

    private static PreferenceResponse and(PreferenceResponse a, PreferenceResponse b) {
        Map<String, Boolean> other = new LinkedHashMap<>();
        b.channels().forEach(c -> other.put(c.channel(), c.enabled()));
        return new PreferenceResponse(a.type(), a.label(), a.channels().stream()
                .map(c -> new PreferenceResponse.ChannelPreference(c.channel(), c.enabled() && other.getOrDefault(c.channel(), true)))
                .toList());
    }
}
