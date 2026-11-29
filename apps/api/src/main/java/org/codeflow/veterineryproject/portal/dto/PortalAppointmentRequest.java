package org.codeflow.veterineryproject.portal.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;
import java.util.UUID;

/** Mobil randevu talebi; startsAt uygun saatler yanıtındaki bir slotun başlangıcıdır. Bitiş hizmet süresinden hesaplanır. */
public record PortalAppointmentRequest(
        @NotNull(message = "Klinik zorunludur.") UUID organizationId,
        @NotNull(message = "Şube zorunludur.") UUID clinicId,
        @NotNull(message = "Hekim zorunludur.") UUID veterinarianId,
        @NotNull(message = "Hizmet zorunludur.") UUID serviceId,
        @NotNull(message = "Hayvan zorunludur.") UUID animalId,
        @NotNull(message = "Randevu saati zorunludur.") OffsetDateTime startsAt,
        @Size(max = 500, message = "Not en fazla 500 karakter olabilir.") String note
) {
}
