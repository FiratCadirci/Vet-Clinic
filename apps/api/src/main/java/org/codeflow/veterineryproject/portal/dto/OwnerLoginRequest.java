package org.codeflow.veterineryproject.portal.dto;

import jakarta.validation.constraints.NotBlank;

public record OwnerLoginRequest(
        @NotBlank(message = "E-posta zorunludur.") String email,
        @NotBlank(message = "Parola zorunludur.") String password
) {
}
