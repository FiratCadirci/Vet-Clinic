package org.codeflow.veterineryproject.portal.dto;

import org.codeflow.veterineryproject.notification.dto.NotificationResponse;

import java.time.OffsetDateTime;
import java.util.UUID;

/** Bildirim modülünün gelen kutusu satırı + hangi klinikten geldiği (sahip birden çok klinikte olabilir). */
public record PortalNotificationResponse(UUID id, UUID organizationId, String organizationName, String type, String title,
                                         String body, UUID animalId, UUID appointmentId, OffsetDateTime readAt,
                                         OffsetDateTime createdAt) {

    public static PortalNotificationResponse of(UUID organizationId, String organizationName, NotificationResponse n) {
        return new PortalNotificationResponse(n.id(), organizationId, organizationName, n.type(), n.title(), n.body(),
                n.animalId(), n.appointmentId(), n.readAt(), n.createdAt());
    }
}
