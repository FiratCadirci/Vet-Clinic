package org.codeflow.veterineryproject.portal.model;

import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule;
import org.codeflow.veterineryproject.portal.dto.PortalVaccineSchedule.DoseState;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.Dose;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.Item;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.Next;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.NextDue;
import org.codeflow.veterineryproject.vaccine.dto.AnimalVaccineScheduleResponse.OtherVaccination;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Portal takvimi personel takviminin birebir çevirisidir: aynı dozlar, aynı sonraki tarih (FG-H1, FG-H3, FG-D4). */
class PortalVaccineScheduleMapperTest {

    private static final LocalDate DUE = LocalDate.of(2026, 12, 1);
    private static final OffsetDateTime GIVEN = OffsetDateTime.of(2026, 11, 10, 10, 0, 0, 0, ZoneOffset.UTC);

    @Test
    void protocolDosesNextAndNearestDueAreCarriedOverUnchanged() {
        UUID record = UUID.randomUUID();
        Item karma = new Item(UUID.randomUUID(), "KARMA", "Karma aşı", 2,
                List.of(new Dose(1, "DONE", null, GIVEN, record), new Dose(2, "PLANNED", DUE, null, null)),
                null, new Next(2, DUE, false, false));
        var staff = new AnimalVaccineScheduleResponse(UUID.randomUUID(), "DOG", null, false, List.of(karma), List.of(),
                new NextDue("Karma aşı", 2, DUE, false));

        PortalVaccineSchedule portal = PortalVaccineScheduleMapper.from(staff);

        var protocol = portal.protocols().getFirst();
        assertThat(protocol.doses()).extracting(PortalVaccineSchedule.Dose::state).containsExactly(DoseState.DONE, DoseState.PLANNED);
        assertThat(protocol.doses().getFirst().vaccinationId()).isEqualTo(record);
        assertThat(protocol.next().dueAt()).isEqualTo(DUE);
        assertThat(PortalVaccineScheduleMapper.nextDueDate(portal)).contains(staff.nextDue().dueAt());
        assertThat(portal.nextDue().booster()).isFalse();
    }

    @Test
    void boosterIsMarkedAndOtherVaccinesAreGroupedByNameWithLatestRecord() {
        Item kuduz = new Item(UUID.randomUUID(), "KUDUZ", "Kuduz", 1, List.of(new Dose(1, "DONE", null, GIVEN, UUID.randomUUID())),
                new AnimalVaccineScheduleResponse.Booster(DUE, false), new Next(2, DUE, false, true));
        UUID latest = UUID.randomUUID();
        var others = List.of(
                new OtherVaccination(UUID.randomUUID(), "İç parazit", GIVEN.minusMonths(3), null),
                new OtherVaccination(latest, "iç parazit ", GIVEN, DUE.plusDays(30)));
        var staff = new AnimalVaccineScheduleResponse(UUID.randomUUID(), "CAT", null, false, List.of(kuduz), others,
                new NextDue("Kuduz", 2, DUE, false));

        PortalVaccineSchedule portal = PortalVaccineScheduleMapper.from(staff);

        assertThat(portal.nextDue().booster()).isTrue();
        assertThat(portal.otherVaccines()).singleElement().satisfies(o -> {
            assertThat(o.vaccinationId()).isEqualTo(latest);
            assertThat(o.doseCount()).isEqualTo(2);
            assertThat(o.nextDueAt()).isEqualTo(DUE.plusDays(30));
        });
    }

    @Test
    void noNextDueWhenStaffScheduleHasNone() {
        var staff = new AnimalVaccineScheduleResponse(UUID.randomUUID(), "BIRD", null, true, List.of(), List.of(), null);
        assertThat(PortalVaccineScheduleMapper.nextDueDate(PortalVaccineScheduleMapper.from(staff))).isEmpty();
    }
}
