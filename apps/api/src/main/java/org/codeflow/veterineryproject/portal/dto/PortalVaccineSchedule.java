package org.codeflow.veterineryproject.portal.dto;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Hayvanın aşı takvimi: onaylı protokollerin dozları (yapıldı / planlandı / gecikti), protokol dışı aşıların
 * sonraki tarihleri ve en yakın aşı (nextDue, FG-H3 "aşı yaklaşma uyarısı").
 */
public record PortalVaccineSchedule(List<ProtocolSchedule> protocols, List<OtherVaccine> otherVaccines, NextDue nextDue) {

    public enum DoseState { DONE, PLANNED, OVERDUE }

    public record ProtocolSchedule(UUID protocolId, String protocolName, int doseCount, List<Dose> doses, Next next) {
    }

    public record Dose(int doseNumber, String vaccineName, DoseState state, LocalDate plannedAt,
                       OffsetDateTime administeredAt, UUID vaccinationId) {
    }

    /** Sıradaki doz; booster=true ise son dozdan sonraki rapel. dueAt bilinmiyorsa null. */
    public record Next(int doseNumber, String vaccineName, LocalDate dueAt, boolean overdue, boolean booster) {
    }

    /** Protokole bağlı olmayan aşının son uygulaması ve hekimin belirlediği sonraki tarih. */
    public record OtherVaccine(UUID vaccinationId, String vaccineName, int doseCount, OffsetDateTime lastAdministeredAt,
                               LocalDate nextDueAt) {
    }

    public record NextDue(String vaccineName, int doseNumber, LocalDate dueAt, boolean overdue, boolean booster) {
    }
}
