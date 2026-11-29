package org.codeflow.veterineryproject.portal.dto;

/** Sahip oturumu: kısa ömürlü erişim token'ı (OWNER_ACCESS) + dönen yenileme token'ı. */
public record OwnerAuthResponse(
        String tokenType,
        String accessToken,
        String refreshToken,
        long expiresInSeconds,
        OwnerProfileResponse owner
) {
}
