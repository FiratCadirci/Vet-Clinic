package org.codeflow.veterineryproject.portal.service;

import org.codeflow.veterineryproject.common.time.ApiDateTime;
import org.codeflow.veterineryproject.portal.dto.PortalBranchResponse;
import org.codeflow.veterineryproject.portal.dto.PortalPetDetailResponse;
import org.codeflow.veterineryproject.portal.dto.PortalPetResponse;
import org.codeflow.veterineryproject.portal.dto.PortalVaccinationResponse;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule;
import org.codeflow.veterineryproject.portal.dto.PortalVisitResponse;
import org.codeflow.veterineryproject.portal.model.VaccineScheduleBuilder;
import org.codeflow.veterineryproject.portal.repository.PortalReadRepository;
import org.codeflow.veterineryproject.portal.repository.PortalReadRepository.TreatmentRow;
import org.codeflow.veterineryproject.vaccine.dto.VaccineRecordResponse;
import org.codeflow.veterineryproject.vaccine.dto.VaccineScheduleTemplate;
import org.codeflow.veterineryproject.vaccine.service.VaccinationService;
import org.codeflow.veterineryproject.vaccine.service.VaccineProtocolService;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Hayvanlarım ve hayvan profili (FG-H1, FG-H3). Aşı kayıtları ve tür şablonu aşı modülünün servislerinden
 * sahibin RLS bağlamında okunur; takvim {@link VaccineScheduleBuilder} ile kurulur. Listedeki "sonraki aşı"
 * profildeki takvimle aynı hesaptan gelir.
 */
@Service
public class PortalPetService {

    private static final int MAX_VACCINATIONS = 200;

    private final OwnerOrganizations organizations;
    private final PortalReadRepository repository;
    private final VaccinationService vaccinations;
    private final VaccineProtocolService protocols;

    public PortalPetService(OwnerOrganizations organizations, PortalReadRepository repository,
                            VaccinationService vaccinations, VaccineProtocolService protocols) {
        this.organizations = organizations;
        this.repository = repository;
        this.vaccinations = vaccinations;
        this.protocols = protocols;
    }

    public List<PortalPetResponse> pets(UUID ownerAccountId) {
        return organizations.readAll(ownerAccountId, link -> repository.pets(link.appUserId()).stream()
                .map(pet -> pet.withNextVaccineAt(VaccineScheduleBuilder
                        .nextDueDate(schedule(template(pet.id()), records(pet.id()))).orElse(null)))
                .toList());
    }

    /** Başka sahibin (ya da bilinmeyen) hayvanı: hiçbir organizasyonda bulunmaz → 404. */
    public PortalPetDetailResponse pet(UUID ownerAccountId, UUID animalId) {
        return organizations.findInAny(ownerAccountId, false,
                link -> repository.pet(link.appUserId(), animalId).map(this::detail), "Hasta bulunamadı.");
    }

    private PortalPetDetailResponse detail(PortalPetResponse pet) {
        VaccineScheduleTemplate template = template(pet.id());
        List<VaccineRecordResponse> records = records(pet.id());
        PortalVaccineSchedule schedule = schedule(template, records);
        Map<UUID, String> clinicNames = repository.branches().stream()
                .collect(Collectors.toMap(PortalBranchResponse::id, PortalBranchResponse::name));
        Map<UUID, Integer> doseNumbers = template.entries().stream()
                .collect(Collectors.toMap(VaccineScheduleTemplate.Entry::doseId, VaccineScheduleTemplate.Entry::doseNumber,
                        (a, b) -> a));
        List<PortalVaccinationResponse> history = records.stream()
                .map(r -> new PortalVaccinationResponse(r.id(), r.vaccineName(),
                        r.protocolDoseId() == null ? null : doseNumbers.get(r.protocolDoseId()), r.administeredAt(),
                        r.nextDueAt(), clinicNames.get(r.clinicId())))
                .toList();
        return new PortalPetDetailResponse(
                pet.withNextVaccineAt(VaccineScheduleBuilder.nextDueDate(schedule).orElse(null)),
                visits(pet.id()), history, schedule);
    }

    private List<PortalVisitResponse> visits(UUID animalId) {
        List<PortalVisitResponse> visits = repository.visits(animalId);
        Map<UUID, List<TreatmentRow>> treatments = repository.treatments(visits.stream().map(PortalVisitResponse::id).toList())
                .stream().collect(Collectors.groupingBy(TreatmentRow::encounterId));
        return visits.stream().map(v -> {
            List<TreatmentRow> items = treatments.getOrDefault(v.id(), List.of());
            return new PortalVisitResponse(v.id(), v.date(), v.clinicName(), v.veterinarianName(), v.complaint(),
                    v.diagnosis(), v.treatmentPlan(), v.weightKg(),
                    items.stream().filter(t -> "PROCEDURE".equals(t.itemType())).map(TreatmentRow::name).toList(),
                    items.stream().filter(t -> "MEDICATION".equals(t.itemType()))
                            .map(t -> new PortalVisitResponse.Medication(t.name(), t.dose(), t.doseUnit(), t.route(),
                                    t.frequency(), t.durationDays()))
                            .toList());
        }).toList();
    }

    private VaccineScheduleTemplate template(UUID animalId) {
        return protocols.templateFor(animalId);
    }

    private List<VaccineRecordResponse> records(UUID animalId) {
        return vaccinations.listByAnimal(animalId, PageRequest.of(0, MAX_VACCINATIONS)).content();
    }

    private static PortalVaccineSchedule schedule(VaccineScheduleTemplate template, List<VaccineRecordResponse> records) {
        return new VaccineScheduleBuilder(template, records, LocalDate.now(ApiDateTime.ZONE)).build();
    }
}
