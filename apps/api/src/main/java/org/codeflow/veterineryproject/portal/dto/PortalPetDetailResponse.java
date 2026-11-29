package org.codeflow.veterineryproject.portal.dto;

import java.util.List;

/** Hayvan profili: ziyaret özetleri (hekim iç notları ve ekler hariç), aşı geçmişi ve aşı takvimi (FG-H1). */
public record PortalPetDetailResponse(
        PortalPetResponse pet,
        List<PortalVisitResponse> visits,
        List<PortalVaccinationResponse> vaccinations,
        PortalVaccineSchedule schedule
) {
}
