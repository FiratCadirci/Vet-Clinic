package org.codeflow.veterineryproject.portal.dto;

import jakarta.validation.constraints.Size;

/** Gerekçe isteğe bağlıdır; boşsa "Hayvan sahibi tarafından iptal edildi" yazılır. */
public record PortalCancelRequest(@Size(max = 500, message = "Gerekçe en fazla 500 karakter olabilir.") String reason) {
}
