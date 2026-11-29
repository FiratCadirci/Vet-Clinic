package org.codeflow.veterineryproject.appointment.service;

import jakarta.persistence.EntityNotFoundException;
import org.codeflow.veterineryproject.appointment.dto.AppointmentResponse;
import org.codeflow.veterineryproject.appointment.model.AppointmentStatus;
import org.codeflow.veterineryproject.appointment.repository.AppointmentJdbcRepository;
import org.codeflow.veterineryproject.appointment.repository.AvailabilityJdbcRepository;
import org.codeflow.veterineryproject.common.api.ConflictException;
import org.codeflow.veterineryproject.common.audit.AuditRecorder;
import org.codeflow.veterineryproject.common.tenant.TenantContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Hayvan sahibinin mobil randevu talebi ve kendi randevusunu iptali (FG-E4, FG-H2). Sahibin organizasyondaki
 * rolsüz kullanıcısının bağlamında, V1/V30 sahip RLS politikalarıyla çalışır. Talep REQUESTED olarak oluşur,
 * klinik onaylar. Uygun saat kuralı personelin kullandığı {@link AvailabilityService} ile aynıdır.
 */
@Service
public class OwnerAppointmentService {

    private static final String DEFAULT_CANCEL_REASON = "Hayvan sahibi tarafından iptal edildi";
    /** Sahip yalnız henüz kabul edilmemiş randevusunu iptal edebilir (owner_cancel_appointment_request ile aynı). */
    private static final Set<AppointmentStatus> OWNER_CANCELLABLE =
            EnumSet.of(AppointmentStatus.REQUESTED, AppointmentStatus.BOOKED, AppointmentStatus.CONFIRMED);

    /** Talep: şube, sahibin müşteri kartı, hayvan, hekim, hizmet ve seçilen boş saat. */
    public record OwnerRequest(UUID clinicId, UUID clientId, UUID animalId, UUID veterinarianId, UUID serviceId,
                               OffsetDateTime startsAt, String note) {
    }

    private final AppointmentService appointments;
    private final AvailabilityService availability;
    private final AppointmentJdbcRepository repository;
    private final AvailabilityJdbcRepository availabilityRepository;
    private final AuditRecorder audit;

    public OwnerAppointmentService(AppointmentService appointments, AvailabilityService availability,
                                   AppointmentJdbcRepository repository, AvailabilityJdbcRepository availabilityRepository,
                                   AuditRecorder audit) {
        this.appointments = appointments;
        this.availability = availability;
        this.repository = repository;
        this.availabilityRepository = availabilityRepository;
        this.audit = audit;
    }

    @Transactional
    public AppointmentResponse request(OwnerRequest request) {
        TenantContext.ContextValues ctx = TenantContext.require();
        appointments.requireBookableAnimal(request.animalId());
        if (!repository.isCurrentOwner(request.animalId(), request.clientId())) {
            throw new EntityNotFoundException("Hasta bulunamadı.");
        }
        ZoneId zone = availabilityRepository.clinicTimezone(request.clinicId()).map(ZoneId::of)
                .orElseThrow(() -> new EntityNotFoundException("Şube bulunamadı."));
        int minutes = repository.activeServiceMinutes(request.serviceId())
                .orElseThrow(() -> new EntityNotFoundException("Hizmet bulunamadı."));

        // Aynı hekime gelen eşzamanlı talepler sırayla değerlendirilir; kilitten sonra boş saat listesi yeniden hesaplanır.
        repository.lockVeterinarianSchedule(ctx.organizationId(), request.veterinarianId());
        LocalDate day = request.startsAt().atZoneSameInstant(zone).toLocalDate();
        boolean free = availability.availability(request.clinicId(), request.serviceId(), request.veterinarianId(), day, null)
                .slots().stream().anyMatch(slot -> slot.startsAt().isEqual(request.startsAt()));
        if (!free) {
            throw new ConflictException("Seçilen saat artık müsait değil. Lütfen başka bir saat seçin.",
                    "SLOT_UNAVAILABLE", Map.of());
        }

        UUID id = UUID.randomUUID();
        repository.insert(id, ctx.organizationId(), request.clinicId(), request.clientId(), request.animalId(),
                request.veterinarianId(), appointments.nextNumber(ctx.organizationId()), "EXAM",
                AppointmentStatus.REQUESTED.name(), request.startsAt(), request.startsAt().plusMinutes(minutes),
                blankToNull(request.note()), null, "MOBILE", request.serviceId(), ctx.userId());
        audit.record("APPOINTMENT_REQUEST", "APPOINTMENT", id, request.clinicId());
        return appointments.get(id);
    }

    /** Başkasının randevusu 404; kabul edilmiş/geçmiş randevu 409. Geçiş, bildirim ve denetim izi personel iptaliyle aynıdır. */
    @Transactional
    public AppointmentResponse cancel(UUID appointmentId, String reason) {
        AppointmentResponse current = appointments.get(appointmentId);
        if (!repository.belongsToCurrentUserClient(appointmentId)) {
            throw new EntityNotFoundException("Randevu bulunamadı.");
        }
        AppointmentStatus status = AppointmentStatus.valueOf(current.status());
        if (!OWNER_CANCELLABLE.contains(status)) {
            throw new ConflictException("Randevu %s durumundan iptal edilemez.".formatted(status),
                    "INVALID_STATUS_TRANSITION", Map.of("from", status.name(), "to", AppointmentStatus.CANCELLED.name()));
        }
        if (!current.startsAt().isAfter(OffsetDateTime.now())) {
            throw new ConflictException("Geçmiş randevu iptal edilemez.", "APPOINTMENT_IN_PAST", Map.of());
        }
        String resolved = blankToNull(reason);
        return appointments.cancel(appointmentId, resolved == null ? DEFAULT_CANCEL_REASON : resolved);
    }

    private static String blankToNull(String v) {
        return v == null || v.isBlank() ? null : v.trim();
    }
}
