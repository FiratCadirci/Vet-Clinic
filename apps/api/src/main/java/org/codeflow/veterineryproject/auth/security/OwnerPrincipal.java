package org.codeflow.veterineryproject.auth.security;

import java.time.Instant;
import java.util.UUID;

/** Portal isteğinin kimliği: organizasyondan bağımsız sahip hesabı. tokenId/tokenExpiresAt çıkışta iptal için. */
public record OwnerPrincipal(UUID ownerAccountId, String email, String tokenId, Instant tokenExpiresAt) {

    /** Portal uçlarının tek yetkisi; personel yetki kodlarından ayrıdır. */
    public static final String AUTHORITY = "PORTAL_OWNER";
}
