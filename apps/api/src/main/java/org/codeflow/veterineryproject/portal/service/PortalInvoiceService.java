package org.codeflow.veterineryproject.portal.service;

import org.codeflow.veterineryproject.portal.dto.PortalInvoiceDetailResponse;
import org.codeflow.veterineryproject.portal.dto.PortalInvoiceSummaryResponse;
import org.codeflow.veterineryproject.portal.repository.PortalReadRepository;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Fatura geçmişi (FG-H3). Yalnız okuma: fatura kesimi/ödeme satış modülündedir; burada sahibin kartına kesilmiş
 * faturalar V1 owner_select_invoices politikasıyla okunur.
 */
@Service
public class PortalInvoiceService {

    private final OwnerOrganizations organizations;
    private final PortalReadRepository repository;

    public PortalInvoiceService(OwnerOrganizations organizations, PortalReadRepository repository) {
        this.organizations = organizations;
        this.repository = repository;
    }

    public List<PortalInvoiceSummaryResponse> invoices(UUID ownerAccountId) {
        return organizations.readAll(ownerAccountId, link -> repository.clientCard(link.appUserId())
                        .map(card -> repository.invoices(card.id())).orElse(List.of()))
                .stream()
                .sorted(Comparator.comparing(PortalInvoiceSummaryResponse::issuedAt,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    /** Başkasının faturası 404. */
    public PortalInvoiceDetailResponse invoice(UUID ownerAccountId, UUID invoiceId) {
        return organizations.findInAny(ownerAccountId, false, link -> repository.clientCard(link.appUserId())
                .flatMap(card -> repository.invoice(card.id(), invoiceId))
                .map(this::detail), "Fatura bulunamadı.");
    }

    private PortalInvoiceDetailResponse detail(PortalInvoiceSummaryResponse invoice) {
        List<PortalInvoiceDetailResponse.Line> lines = repository.invoiceLines(invoice.id());
        BigDecimal subtotal = lines.stream().map(l -> l.quantity().multiply(l.unitPrice()))
                .reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2, java.math.RoundingMode.HALF_UP);
        BigDecimal discount = sum(lines.stream().map(PortalInvoiceDetailResponse.Line::discountAmount).toList());
        BigDecimal tax = sum(lines.stream().map(PortalInvoiceDetailResponse.Line::taxAmount).toList());
        return new PortalInvoiceDetailResponse(invoice, subtotal, discount, tax, lines);
    }

    private static BigDecimal sum(List<BigDecimal> values) {
        return values.stream().map(v -> Optional.ofNullable(v).orElse(BigDecimal.ZERO)).reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}
