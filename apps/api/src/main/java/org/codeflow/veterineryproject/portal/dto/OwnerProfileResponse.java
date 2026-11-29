package org.codeflow.veterineryproject.portal.dto;

import java.util.List;
import java.util.UUID;

/** Sahip hesabı ve kartının bağlı olduğu klinikler (organizasyonlar). */
public record OwnerProfileResponse(UUID id, String email, String fullName, String phone,
                                   List<OrganizationSummary> organizations) {

    public record OrganizationSummary(UUID id, String name) {
    }
}
