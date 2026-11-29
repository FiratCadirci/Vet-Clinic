package org.codeflow.veterineryproject.portal.dto;

import java.util.UUID;

public record PortalBranchResponse(UUID id, String name, String phone, String email, String address) {
}
