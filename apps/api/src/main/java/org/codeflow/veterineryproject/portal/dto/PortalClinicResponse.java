package org.codeflow.veterineryproject.portal.dto;

import java.util.List;
import java.util.UUID;

/** Sahibin kayıtlı olduğu klinik (organizasyon) ve randevu alabileceği şubelerin iletişim bilgileri (FG-H3). */
public record PortalClinicResponse(UUID organizationId, String name, List<PortalBranchResponse> branches) {
}
