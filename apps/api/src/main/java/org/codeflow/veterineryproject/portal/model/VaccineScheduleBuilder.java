package org.codeflow.veterineryproject.portal.model;

import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.Dose;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.DoseState;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.Next;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.NextDue;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.OtherVaccine;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.ProtocolSchedule;
import org.codeflow.veterineryproject.vaccine.dto.VaccineRecordResponse;
import org.codeflow.veterineryproject.vaccine.dto.VaccineScheduleTemplate;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * BUILDER: aşı modülünün türe göre ürettiği şablonu ({@code VaccineScheduleFactories}) ve yapılmış aşı kayıtlarını
 * sahibe gösterilecek takvime çevirir. Saf alan sınıfıdır (veritabanı/Spring yok), birim testiyle doğrulanır.
 * Kurallar: kayıtla eşleşen doz yapılmıştır; sıradaki doz tarihi önceki dozun kaydındaki sonraki tarih (hekim
 * değiştirmiş olabilir), yoksa önceki doz + aralık; ilk doz için şablonun en erken tarihi. Tüm dozlar yapıldıysa
 * sıradaki rapeldir. Protokole bağlı olmayan aşılar için aşı adı başına son kaydın sonraki tarihi kullanılır
 * (aşı modülündeki "due" kuralıyla aynı). nextDue tüm adaylar içinde en yakın tarihtir.
 */
public final class VaccineScheduleBuilder {

    private final VaccineScheduleTemplate template;
    private final List<VaccineRecordResponse> records;
    private final LocalDate today;

    public VaccineScheduleBuilder(VaccineScheduleTemplate template, List<VaccineRecordResponse> records, LocalDate today) {
        this.template = template;
        this.records = records == null ? List.of() : records;
        this.today = today;
    }

    public PortalVaccineSchedule build() {
        List<VaccineScheduleTemplate.Entry> entries = template == null || template.entries() == null
                ? List.of() : template.entries();
        Map<UUID, VaccineRecordResponse> latestByDose = new HashMap<>();
        for (VaccineRecordResponse r : records) {
            if (r.protocolDoseId() != null) {
                latestByDose.merge(r.protocolDoseId(), r,
                        (a, b) -> a.administeredAt().isAfter(b.administeredAt()) ? a : b);
            }
        }

        Map<UUID, List<VaccineScheduleTemplate.Entry>> byProtocol = new LinkedHashMap<>();
        entries.forEach(e -> byProtocol.computeIfAbsent(e.protocolId(), k -> new ArrayList<>()).add(e));
        List<ProtocolSchedule> protocols = byProtocol.values().stream().map(doses -> protocol(doses, latestByDose)).toList();

        Set<UUID> templateDoses = entries.stream().map(VaccineScheduleTemplate.Entry::doseId).collect(Collectors.toSet());
        List<OtherVaccine> others = otherVaccines(templateDoses);
        return new PortalVaccineSchedule(protocols, others, nextDue(protocols, others));
    }

    private ProtocolSchedule protocol(List<VaccineScheduleTemplate.Entry> entries, Map<UUID, VaccineRecordResponse> done) {
        List<VaccineScheduleTemplate.Entry> sorted = entries.stream()
                .sorted(Comparator.comparingInt(VaccineScheduleTemplate.Entry::doseNumber)).toList();
        List<Dose> doses = new ArrayList<>();
        Next next = null;
        VaccineRecordResponse previous = null;
        VaccineRecordResponse last = null;
        for (VaccineScheduleTemplate.Entry entry : sorted) {
            VaccineRecordResponse record = done.get(entry.doseId());
            if (record != null) {
                doses.add(new Dose(entry.doseNumber(), entry.vaccineName(), DoseState.DONE, null, record.administeredAt(),
                        record.id()));
                previous = record;
                last = record;
                continue;
            }
            LocalDate planned = plannedDate(entry, previous);
            boolean overdue = planned != null && planned.isBefore(today);
            doses.add(new Dose(entry.doseNumber(), entry.vaccineName(), overdue ? DoseState.OVERDUE : DoseState.PLANNED,
                    planned, null, null));
            if (next == null) {
                next = new Next(entry.doseNumber(), entry.vaccineName(), planned, overdue, false);
            }
            previous = null;
        }
        VaccineScheduleTemplate.Entry first = sorted.get(0);
        if (next == null && last != null) {
            LocalDate booster = last.nextDueAt() != null ? last.nextDueAt()
                    : first.boosterIntervalDays() == null ? null
                    : last.administeredAt().toLocalDate().plusDays(first.boosterIntervalDays());
            if (booster != null) {
                next = new Next(sorted.size() + 1, last.vaccineName(), booster, booster.isBefore(today), true);
            }
        }
        return new ProtocolSchedule(first.protocolId(), first.protocolName(), sorted.size(), doses, next);
    }

    /** Önceki doz yapılmadıysa (ilk doz hariç) tarih belirlenemez. */
    private static LocalDate plannedDate(VaccineScheduleTemplate.Entry entry, VaccineRecordResponse previous) {
        if (previous != null) {
            if (previous.nextDueAt() != null) {
                return previous.nextDueAt();
            }
            return entry.intervalFromPreviousDays() == null ? null
                    : previous.administeredAt().toLocalDate().plusDays(entry.intervalFromPreviousDays());
        }
        return entry.doseNumber() == 1 ? entry.earliestDate() : null;
    }

    private List<OtherVaccine> otherVaccines(Set<UUID> templateDoses) {
        Map<String, List<VaccineRecordResponse>> byName = new LinkedHashMap<>();
        records.stream()
                .filter(r -> r.protocolDoseId() == null || !templateDoses.contains(r.protocolDoseId()))
                .forEach(r -> byName.computeIfAbsent(r.vaccineName().toLowerCase(Locale.ROOT), k -> new ArrayList<>()).add(r));
        return byName.values().stream().map(list -> {
            VaccineRecordResponse latest = list.stream().max(Comparator.comparing(VaccineRecordResponse::administeredAt)).orElseThrow();
            return new OtherVaccine(latest.id(), latest.vaccineName(), list.size(), latest.administeredAt(), latest.nextDueAt());
        }).sorted(Comparator.comparing(OtherVaccine::vaccineName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    private NextDue nextDue(List<ProtocolSchedule> protocols, List<OtherVaccine> others) {
        List<NextDue> candidates = new ArrayList<>();
        protocols.stream().map(ProtocolSchedule::next).filter(n -> n != null && n.dueAt() != null)
                .forEach(n -> candidates.add(new NextDue(n.vaccineName(), n.doseNumber(), n.dueAt(), n.overdue(), n.booster())));
        others.stream().filter(o -> o.nextDueAt() != null)
                .forEach(o -> candidates.add(new NextDue(o.vaccineName(), o.doseCount() + 1, o.nextDueAt(),
                        o.nextDueAt().isBefore(today), false)));
        return candidates.stream().min(Comparator.comparing(NextDue::dueAt)).orElse(null);
    }

    public static Optional<LocalDate> nextDueDate(PortalVaccineSchedule schedule) {
        return Optional.ofNullable(schedule.nextDue()).map(NextDue::dueAt);
    }
}
