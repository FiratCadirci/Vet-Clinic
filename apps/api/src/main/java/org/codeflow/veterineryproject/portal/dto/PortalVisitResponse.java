package org.codeflow.veterineryproject.portal.dto;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Kapanmış muayenenin sahibe gösterilen özeti (FG-H1, FOG-13): şikayet, tanı, plan, yapılan işlemler ve ilaçlar.
 * Hekimin iç notları, öykü/muayene metni, tedavi kalemi notları ve dosya ekleri bilinçli olarak yoktur.
 */
public record PortalVisitResponse(
        UUID id,
        OffsetDateTime date,
        String clinicName,
        String veterinarianName,
        String complaint,
        String diagnosis,
        String treatmentPlan,
        BigDecimal weightKg,
        List<String> procedures,
        List<Medication> medications
) {
    public record Medication(String name, BigDecimal dose, String doseUnit, String route, String frequency,
                             Integer durationDays) {
    }
}
