package org.codeflow.veterineryproject.portal.dto;

import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import org.codeflow.veterineryproject.appointment.dto.AppointmentDateTimeSerializer;

import java.time.OffsetDateTime;
import java.util.UUID;

/** Sahibin randevusu. Personelin iç notu (internalNotes) yoktur; note sahibin talep notudur. */
public record PortalAppointmentResponse(
        UUID id,
        String appointmentNo,
        UUID organizationId,
        String organizationName,
        UUID clinicId,
        String clinicName,
        String clinicPhone,
        UUID animalId,
        String animalName,
        UUID veterinarianId,
        String veterinarianName,
        UUID serviceId,
        String serviceName,
        String status,
        @JsonSerialize(using = AppointmentDateTimeSerializer.class) OffsetDateTime startsAt,
        @JsonSerialize(using = AppointmentDateTimeSerializer.class) OffsetDateTime endsAt,
        String note,
        String cancellationReason,
        String bookingChannel
) {
}
