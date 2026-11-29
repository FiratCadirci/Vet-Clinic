package org.codeflow.veterineryproject.portal.dto;

import java.math.BigDecimal;
import java.util.List;

/** Fatura ayrıntısı: subtotal indirim öncesi KDV hariç tutar; subtotal - discountTotal + taxTotal = total. */
public record PortalInvoiceDetailResponse(PortalInvoiceSummaryResponse invoice, BigDecimal subtotal,
                                          BigDecimal discountTotal, BigDecimal taxTotal, List<Line> lines) {

    public record Line(String description, BigDecimal quantity, BigDecimal unitPrice, BigDecimal discountAmount,
                       BigDecimal taxAmount, BigDecimal lineTotal) {
    }
}
