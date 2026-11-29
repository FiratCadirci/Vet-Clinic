package org.codeflow.veterineryproject.portal.model;

import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.Dose;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.DoseState;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.Next;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.NextDue;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.OtherVaccine;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.ProtocolSchedule;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.Item;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.OtherVaccination;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.time.LocalDate;

/**
 * ADAPTER: personel ekranının da kullandığı aşı takvimini ({@code VaccineProtocolService.scheduleFor} →
 * {@code VaccineScheduleCalculator}) mobil uygulamanın beklediği biçime çevirir. Hesap tek yerde yapılır; böylece web
 * ve mobil aynı hayvan için her zaman aynı "sonraki aşı" tarihini gösterir. Saf sınıftır, birim testiyle doğrulanır.
 */
public final class PortalVaccineScheduleMapper {

    /** Aşı adları Türkçe: "İç parazit" ile "iç parazit" aynı aşıdır (Locale.ROOT'ta İ → i̇ olur). */
    private static final Locale TR = Locale.forLanguageTag("tr");

    private PortalVaccineScheduleMapper() {
    }

    public static PortalVaccineSchedule from(AnimalVaccineScheduleResponse schedule) {
        List<ProtocolSchedule> protocols = schedule.items().stream().map(PortalVaccineScheduleMapper::protocol).toList();
        return new PortalVaccineSchedule(protocols, others(schedule.otherVaccinations()), nextDue(schedule));
    }

    public static Optional<LocalDate> nextDueDate(PortalVaccineSchedule schedule) {
        return Optional.ofNullable(schedule.nextDue()).map(NextDue::dueAt);
    }

    private static ProtocolSchedule protocol(Item item) {
        List<Dose> doses = item.doses().stream()
                .map(d -> new Dose(d.doseNumber(), item.vaccineName(), DoseState.valueOf(d.status()), d.plannedAt(),
                        d.administeredAt(), d.recordId()))
                .toList();
        Next next = item.next() == null ? null
                : new Next(item.next().doseNumber(), item.vaccineName(), item.next().dueAt(), item.next().overdue(),
                        item.next().booster());
        return new ProtocolSchedule(item.protocolId(), item.vaccineName(), item.doseCount(), doses, next);
    }

    /** Protokol dışı aşılar ad başına tek satır: son uygulama, uygulama sayısı ve son kayıttaki sonraki tarih. */
    private static List<OtherVaccine> others(List<OtherVaccination> others) {
        Map<String, List<OtherVaccination>> byName = new LinkedHashMap<>();
        others.stream().sorted(Comparator.comparing(OtherVaccination::administeredAt))
                .forEach(o -> byName.computeIfAbsent(o.vaccineName().trim().toLowerCase(TR), k -> new java.util.ArrayList<>()).add(o));
        return byName.values().stream().map(list -> {
            OtherVaccination last = list.getLast();
            return new OtherVaccine(last.recordId(), last.vaccineName(), list.size(), last.administeredAt(), last.nextDueAt());
        }).toList();
    }

    private static NextDue nextDue(AnimalVaccineScheduleResponse schedule) {
        AnimalVaccineScheduleResponse.NextDue n = schedule.nextDue();
        if (n == null) {
            return null;
        }
        boolean booster = schedule.items().stream().anyMatch(i -> i.next() != null && i.next().booster()
                && n.dueAt().equals(i.next().dueAt()) && n.vaccineName().equals(i.vaccineName()));
        return new NextDue(n.vaccineName(), n.doseNumber(), n.dueAt(), n.overdue(), booster);
    }
}
