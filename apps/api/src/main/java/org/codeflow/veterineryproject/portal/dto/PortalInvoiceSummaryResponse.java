package org.codeflow.veterineryproject.portal.dto;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

/** Kesilmiş fatura (taslak ve iptal sahibe gösterilmez). Tutarlar TL, numeric. */
public record PortalInvoiceSummaryResponse(UUID id, UUID organizationId, String organizationName, String invoiceNo,
                                           String clinicName, OffsetDateTime issuedAt, String status, String animalName,
                                           String currency, BigDecimal total, BigDecimal paid) {
}
