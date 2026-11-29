package org.codeflow.veterineryproject.portal.service;

import jakarta.persistence.EntityNotFoundException;
import org.codeflow.veterineryproject.appointment.dto.AppointmentResponse;
import org.codeflow.veterineryproject.appointment.dto.AvailabilityResponse;
import org.codeflow.veterineryproject.appointment.dto.BookingOptionsResponse;
import org.codeflow.veterineryproject.appointment.repository.AppointmentJdbcRepository.Filter;
import org.codeflow.veterineryproject.appointment.service.AppointmentService;
import org.codeflow.veterineryproject.appointment.service.AvailabilityService;
import org.codeflow.veterineryproject.appointment.service.OwnerAppointmentService;
import org.codeflow.veterineryproject.appointment.service.OwnerAppointmentService.OwnerRequest;
import org.codeflow.veterineryproject.portal.dto.PortalAppointmentRequest;
import org.codeflow.veterineryproject.portal.dto.PortalAppointmentResponse;
import org.codeflow.veterineryproject.portal.dto.PortalBookingOptionsResponse;
import org.codeflow.veterineryproject.portal.dto.PortalBranchResponse;
import org.codeflow.veterineryproject.portal.dto.PortalClinicResponse;
import org.codeflow.veterineryproject.portal.model.OwnerLink;
import org.codeflow.veterineryproject.portal.repository.PortalReadRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Klinikler, randevu seçenekleri, uygun saatler, randevularım, talep ve iptal (FG-H2, FG-H3, FG-E4).
 * Hesaplar randevu modülünün servisleriyle (AvailabilityService/SlotCalculator, OwnerAppointmentService)
 * sahibin organizasyon bağlamında yapılır; portal yalnız organizasyonu seçer ve yanıtı sahibe göre şekillendirir.
 */
@Service
public class PortalAppointmentService {

    private static final int MAX_APPOINTMENTS = 200;

    private final OwnerOrganizations organizations;
    private final PortalReadRepository repository;
    private final AvailabilityService availability;
    private final AppointmentService appointments;
    private final OwnerAppointmentService ownerAppointments;

    public PortalAppointmentService(OwnerOrganizations organizations, PortalReadRepository repository,
                                    AvailabilityService availability, AppointmentService appointments,
                                    OwnerAppointmentService ownerAppointments) {
        this.organizations = organizations;
        this.repository = repository;
        this.availability = availability;
        this.appointments = appointments;
        this.ownerAppointments = ownerAppointments;
    }

    public List<PortalClinicResponse> clinics(UUID ownerAccountId) {
        List<PortalClinicResponse> result = new ArrayList<>();
        for (OwnerLink link : organizations.links(ownerAccountId)) {
            result.add(new PortalClinicResponse(link.organizationId(), link.organizationName(),
                    organizations.read(link, repository::branches)));
        }
        return result;
    }

    /** Şubeler, süresi tanımlı aktif hizmetler ve her şubede çalışan hekimler. */
    public PortalBookingOptionsResponse bookingOptions(UUID ownerAccountId, UUID organizationId) {
        OwnerLink link = organizations.require(ownerAccountId, organizationId);
        return organizations.read(link, () -> {
            List<PortalBranchResponse> branches = repository.branches();
            List<BookingOptionsResponse.ServiceOption> services = List.of();
            List<PortalBookingOptionsResponse.VeterinarianOption> vets = new ArrayList<>();
            for (PortalBranchResponse branch : branches) {
                BookingOptionsResponse options = availability.bookingOptions(branch.id());
                services = options.services().stream().filter(s -> s.durationMinutes() != null).toList();
                options.veterinarians().forEach(v ->
                        vets.add(new PortalBookingOptionsResponse.VeterinarianOption(v.id(), v.fullName(), branch.id())));
            }
            return new PortalBookingOptionsResponse(organizationId, branches, services, vets);
        });
    }

    /** Uygun saatler: personel ekranındaki hesapla aynı (FG-E2). Görünmeyen şube/hekim/hizmet 404. */
    public AvailabilityResponse availability(UUID ownerAccountId, UUID organizationId, UUID clinicId, UUID serviceId,
                                             UUID veterinarianId, LocalDate date) {
        if (clinicId == null || serviceId == null || veterinarianId == null || date == null) {
            throw new IllegalArgumentException("clinicId, serviceId, veterinarianId ve date zorunludur.");
        }
        OwnerLink link = organizations.require(ownerAccountId, organizationId);
        return organizations.read(link, () -> {
            requireBranch(clinicId);
            return availability.availability(clinicId, serviceId, veterinarianId, date, null);
        });
    }

    /** Tüm kliniklerdeki randevular, yeniden eskiye. */
    public List<PortalAppointmentResponse> appointments(UUID ownerAccountId) {
        List<PortalAppointmentResponse> all = organizations.readAll(ownerAccountId, link ->
                repository.clientCard(link.appUserId()).map(card -> {
                    Map<UUID, PortalBranchResponse> branches = branchMap();
                    Filter filter = new Filter(null, null, null, null, List.of(), null, null, card.id(), null);
                    return appointments.list(filter, PageRequest.of(0, MAX_APPOINTMENTS, Sort.by(Sort.Order.desc("startsAt"))))
                            .content().stream().map(a -> toResponse(link, branches, a)).toList();
                }).orElse(List.of()));
        return all.stream().sorted(Comparator.comparing(PortalAppointmentResponse::startsAt).reversed()).toList();
    }

    /** Randevu talebi (REQUESTED). Hayvan sahibin değilse 404, vefat etmişse 409, saat doluysa 409. */
    public PortalAppointmentResponse request(UUID ownerAccountId, PortalAppointmentRequest request) {
        OwnerLink link = organizations.require(ownerAccountId, request.organizationId());
        return organizations.write(link, () -> {
            UUID clientId = repository.clientCard(link.appUserId()).map(PortalReadRepository.ClientCard::id)
                    .orElseThrow(() -> new EntityNotFoundException("Hasta bulunamadı."));
            repository.pet(link.appUserId(), request.animalId())
                    .orElseThrow(() -> new EntityNotFoundException("Hasta bulunamadı."));
            requireBranch(request.clinicId());
            AppointmentResponse created = ownerAppointments.request(new OwnerRequest(request.clinicId(), clientId,
                    request.animalId(), request.veterinarianId(), request.serviceId(), request.startsAt(), request.note()));
            return toResponse(link, branchMap(), created);
        });
    }

    /** Sahibin kendi randevusunu iptali; başkasının randevusu hiçbir organizasyonda bulunmaz → 404. */
    public PortalAppointmentResponse cancel(UUID ownerAccountId, UUID appointmentId, String reason) {
        return organizations.findInAny(ownerAccountId, true, link -> {
            if (!repository.ownsAppointment(link.appUserId(), appointmentId)) {
                return Optional.empty();
            }
            return Optional.of(toResponse(link, branchMap(), ownerAppointments.cancel(appointmentId, reason)));
        }, "Randevu bulunamadı.");
    }

    private void requireBranch(UUID clinicId) {
        if (!branchMap().containsKey(clinicId)) {
            throw new EntityNotFoundException("Şube bulunamadı.");
        }
    }

    private Map<UUID, PortalBranchResponse> branchMap() {
        return repository.branches().stream().collect(Collectors.toMap(PortalBranchResponse::id, Function.identity()));
    }

    private static PortalAppointmentResponse toResponse(OwnerLink link, Map<UUID, PortalBranchResponse> branches,
                                                        AppointmentResponse a) {
        PortalBranchResponse branch = branches.get(a.clinicId());
        return new PortalAppointmentResponse(a.id(), a.appointmentNo(), link.organizationId(), link.organizationName(),
                a.clinicId(), branch == null ? null : branch.name(), branch == null ? null : branch.phone(),
                a.animalId(), a.animalName(), a.veterinarianId(), a.veterinarianName(), a.serviceId(), a.serviceName(),
                a.status(), a.startsAt(), a.endsAt(), a.reason(), a.cancellationReason(), a.bookingChannel());
    }
}
