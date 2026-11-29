package org.codeflow.veterineryproject.portal.dto;

import jakarta.validation.constraints.NotBlank;

public record OwnerRefreshRequest(@NotBlank(message = "Yenileme token'ı zorunludur.") String refreshToken) {
}
