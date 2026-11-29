package org.codeflow.veterineryproject.portal.dto;

import java.time.LocalDate;
import java.util.UUID;

/** Sahibin hayvanı (hayvanlarım listesi). nextVaccineAt, profildeki aşı takviminin nextDue tarihiyle aynı hesaptır. */
public record PortalPetResponse(
        UUID id,
        UUID organizationId,
        String organizationName,
        String name,
        String speciesCode,
        String speciesName,
        String breed,
        String sex,
        LocalDate birthDate,
        String microchipNo,
        String allergies,
        boolean deceased,
        LocalDate nextVaccineAt
) {
    public PortalPetResponse withNextVaccineAt(LocalDate value) {
        return new PortalPetResponse(id, organizationId, organizationName, name, speciesCode, speciesName, breed, sex,
                birthDate, microchipNo, allergies, deceased, value);
    }
}
