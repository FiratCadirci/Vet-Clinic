package org.codeflow.veterineryproject.portal.dto;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/** Aşı geçmişi satırı; lot, hekim notu vb. klinik ayrıntılar sahibe gösterilmez. */
public record PortalVaccinationResponse(UUID id, String vaccineName, Integer doseNumber, OffsetDateTime administeredAt,
                                        LocalDate nextDueAt, String clinicName) {
}
