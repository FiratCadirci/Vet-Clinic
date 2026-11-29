package org.codeflow.veterineryproject.portal.model;

import java.util.UUID;

/** Sahip hesabının bir organizasyondaki kimliği: portal isteği bu (organizasyon, app_user) bağlamında çalışır. */
public record OwnerLink(UUID organizationId, String organizationName, UUID appUserId) {
}
