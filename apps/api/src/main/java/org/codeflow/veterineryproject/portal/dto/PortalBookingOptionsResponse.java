package org.codeflow.veterineryproject.portal.dto;

import org.codeflow.veterineryproject.appointment.dto.BookingOptionsResponse.ServiceOption;

import java.util.List;
import java.util.UUID;

/** Randevu talebi formu: şube → hizmet → hekim seçenekleri (FG-H2). Hekim, çalıştığı her şube için ayrı satırdır. */
public record PortalBookingOptionsResponse(UUID organizationId, List<PortalBranchResponse> branches,
                                           List<ServiceOption> services, List<VeterinarianOption> veterinarians) {

    public record VeterinarianOption(UUID id, String fullName, UUID clinicId) {
    }
}
