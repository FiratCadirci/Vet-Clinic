package org.codeflow.veterineryproject.portal.controller;

import jakarta.validation.Valid;
import org.codeflow.veterineryproject.appointment.dto.AvailabilityResponse;
import org.codeflow.veterineryproject.auth.security.OwnerPrincipal;
import org.codeflow.veterineryproject.portal.dto.PortalAppointmentRequest;
import org.codeflow.veterineryproject.portal.dto.PortalAppointmentResponse;
import org.codeflow.veterineryproject.portal.dto.PortalBookingOptionsResponse;
import org.codeflow.veterineryproject.portal.dto.PortalCancelRequest;
import org.codeflow.veterineryproject.portal.dto.PortalClinicResponse;
import org.codeflow.veterineryproject.portal.dto.PortalInvoiceDetailResponse;
import org.codeflow.veterineryproject.portal.dto.PortalInvoiceSummaryResponse;
import org.codeflow.veterineryproject.portal.dto.PortalPetDetailResponse;
import org.codeflow.veterineryproject.portal.dto.PortalPetResponse;
import org.codeflow.veterineryproject.portal.service.PortalAppointmentService;
import org.codeflow.veterineryproject.portal.service.PortalInvoiceService;
import org.codeflow.veterineryproject.portal.service.PortalPetService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Hayvan sahibi mobil API'si (modül H). Tüm uçlar yalnız giriş yapan sahibin kendi kayıtlarını döner; başkasına ait
 * kimlik istenirse 404. Organizasyon bağlamı token'daki hesaptan çözülür, istekteki organizationId yalnız seçimdir
 * ve sahibin bağlı olmadığı organizasyon 404 alır.
 */
@RestController
@RequestMapping("/api/portal")
@PreAuthorize("hasAuthority('" + OwnerPrincipal.AUTHORITY + "')")
public class PortalController {

    private final PortalPetService pets;
    private final PortalAppointmentService appointments;
    private final PortalInvoiceService invoices;

    public PortalController(PortalPetService pets, PortalAppointmentService appointments, PortalInvoiceService invoices) {
        this.pets = pets;
        this.appointments = appointments;
        this.invoices = invoices;
    }

    @GetMapping("/pets")
    public List<PortalPetResponse> pets(@AuthenticationPrincipal OwnerPrincipal owner) {
        return pets.pets(owner.ownerAccountId());
    }

    @GetMapping("/pets/{id}")
    public PortalPetDetailResponse pet(@AuthenticationPrincipal OwnerPrincipal owner, @PathVariable UUID id) {
        return pets.pet(owner.ownerAccountId(), id);
    }

    @GetMapping("/clinics")
    public List<PortalClinicResponse> clinics(@AuthenticationPrincipal OwnerPrincipal owner) {
        return appointments.clinics(owner.ownerAccountId());
    }

    @GetMapping("/organizations/{organizationId}/booking-options")
    public PortalBookingOptionsResponse bookingOptions(@AuthenticationPrincipal OwnerPrincipal owner,
                                                       @PathVariable UUID organizationId) {
        return appointments.bookingOptions(owner.ownerAccountId(), organizationId);
    }

    /** {@code date}: klinik yerel günü (yyyy-MM-dd). */
    @GetMapping("/availability")
    public AvailabilityResponse availability(@AuthenticationPrincipal OwnerPrincipal owner,
                                             @RequestParam UUID organizationId,
                                             @RequestParam(required = false) UUID clinicId,
                                             @RequestParam(required = false) UUID serviceId,
                                             @RequestParam(required = false) UUID veterinarianId,
                                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return appointments.availability(owner.ownerAccountId(), organizationId, clinicId, serviceId, veterinarianId, date);
    }

    @GetMapping("/appointments")
    public List<PortalAppointmentResponse> appointments(@AuthenticationPrincipal OwnerPrincipal owner) {
        return appointments.appointments(owner.ownerAccountId());
    }

    /** Randevu talebi: "onay bekliyor" (REQUESTED) olarak oluşur, klinik onaylayınca bildirim gelir. */
    @PostMapping("/appointments")
    @ResponseStatus(HttpStatus.CREATED)
    public PortalAppointmentResponse request(@AuthenticationPrincipal OwnerPrincipal owner,
                                             @Valid @RequestBody PortalAppointmentRequest request) {
        return appointments.request(owner.ownerAccountId(), request);
    }

    @PostMapping("/appointments/{id}/cancel")
    public PortalAppointmentResponse cancel(@AuthenticationPrincipal OwnerPrincipal owner, @PathVariable UUID id,
                                            @Valid @RequestBody(required = false) PortalCancelRequest request) {
        return appointments.cancel(owner.ownerAccountId(), id, request == null ? null : request.reason());
    }

    @GetMapping("/invoices")
    public List<PortalInvoiceSummaryResponse> invoices(@AuthenticationPrincipal OwnerPrincipal owner) {
        return invoices.invoices(owner.ownerAccountId());
    }

    @GetMapping("/invoices/{id}")
    public PortalInvoiceDetailResponse invoice(@AuthenticationPrincipal OwnerPrincipal owner, @PathVariable UUID id) {
        return invoices.invoice(owner.ownerAccountId(), id);
    }
}
