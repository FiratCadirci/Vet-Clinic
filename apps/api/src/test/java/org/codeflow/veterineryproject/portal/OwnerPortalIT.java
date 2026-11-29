package org.codeflow.veterineryproject.portal;

import com.fasterxml.jackson.databind.JsonNode;
import org.codeflow.veterineryproject.common.test.ApiTestSupport;
import org.codeflow.veterineryproject.common.test.ClinicalTestData;
import org.codeflow.veterineryproject.common.test.PortalTestData;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.codeflow.veterineryproject.common.test.PortalTestData.*;
import static org.codeflow.veterineryproject.common.test.RegistrationTestData.EMAIL_RECEPTION_A1;
import static org.codeflow.veterineryproject.common.test.TenantTestData.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Hayvan sahibi mobil API'si (FG-B3, FG-H1..H4, FG-E4, FG-I1/I2 sahip tarafı, FOG-13): kayıtla iki organizasyondaki
 * kartların bağlanması, token türü ayrımı, yalnız kendi kayıtları (başkasınınki 404), iç notsuz ziyaret özeti,
 * uygun saat → talep → iptal, eşzamanlı talep, bildirim/tercih/push cihazı ve randevuda hizmet sütunu.
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class OwnerPortalIT extends ApiTestSupport {

    private static final ZoneId ISTANBUL = ZoneId.of("Europe/Istanbul");
    private static final LocalDate DAY = LocalDate.of(2035, 5, 7);
    private static final LocalDate RACE_DAY = LocalDate.of(2035, 5, 8);
    private static final String PASSWORD = "Parola123";

    private JsonNode ownerSession;
    private String owner;
    private String stranger;

    @BeforeAll
    void registerOwners() throws Exception {
        PortalTestData.seed(superUserDataSource());
        ownerSession = body(register("Portal Sahip", OWNER_EMAIL, OWNER_PHONE).andExpect(status().isCreated()));
        owner = ownerSession.get("accessToken").asText();
        stranger = body(register("Portal Yabancı", STRANGER_EMAIL, STRANGER_PHONE).andExpect(status().isCreated()))
                .get("accessToken").asText();
    }

    @AfterAll
    void cleanUpPortalData() {
        PortalTestData.cleanup(superUserDataSource());
    }

    // ---- FG-B3: kayıt ve kart bağlama ------------------------------------------------------------------------------

    @Test
    void registrationLinksCardsInTwoOrganizationsByEmailAndNormalizedPhone() {
        List<String> orgs = new ArrayList<>();
        ownerSession.get("owner").get("organizations").forEach(o -> orgs.add(o.get("id").asText()));
        assertThat(orgs).containsExactlyInAnyOrder(ORG_A.toString(), ORG_B.toString());
        assertThat(ownerSession.get("refreshToken").asText()).isNotBlank();
        assertThat(ownerSession.get("owner").get("email").asText()).isEqualTo(OWNER_EMAIL);

        // Her organizasyonda rolsüz bir app_user kartın mobil hesabı olur; sahiplik → mobil erişim açılır.
        for (UUID client : new UUID[]{CLIENT_A, CLIENT_B}) {
            assertThat(ClinicalTestData.text(superUserDataSource(),
                    "SELECT count(*) FROM vet.clients c JOIN vet.owner_account_links l ON l.organization_id = c.organization_id "
                            + "AND l.app_user_id = c.app_user_id WHERE c.id = ?", client)).isEqualTo("1");
        }
        assertThat(ClinicalTestData.count(superUserDataSource(),
                "SELECT count(*) FROM vet.user_clinic_roles WHERE user_id IN (SELECT app_user_id FROM vet.owner_account_links)"))
                .isZero();
        assertThat(ClinicalTestData.text(superUserDataSource(),
                "SELECT app_user_id IS NULL FROM vet.clients WHERE id = ?", STRANGER_CLIENT)).isEqualTo("f");
    }

    @Test
    void cardOpenedAfterRegistrationIsLinkedOnNextLogin() throws Exception {
        JsonNode registered = body(register("Portal Geç", LATE_EMAIL, LATE_PHONE).andExpect(status().isCreated()));
        assertThat(registered.get("owner").get("organizations")).isEmpty();
        assertThat(body(getJson(registered.get("accessToken").asText(), "/api/portal/pets"))).isEmpty();

        PortalTestData.lateCard(superUserDataSource());
        JsonNode login = body(postPublic("/api/portal/auth/login", Map.of("email", LATE_EMAIL, "password", PASSWORD))
                .andExpect(status().isOk()));
        assertThat(login.get("owner").get("organizations").get(0).get("id").asText()).isEqualTo(ORG_B.toString());
        assertThat(ids(body(getJson(login.get("accessToken").asText(), "/api/portal/pets"))))
                .containsExactly(LATE_ANIMAL.toString());
    }

    @Test
    void duplicateEmailIs409AndInvalidRegistrationIs400() throws Exception {
        register("Başka", OWNER_EMAIL.toUpperCase(), "05550000000").andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("OWNER_EMAIL_TAKEN"));
        register("", "gecersiz", "12", "kisa").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.fields.email").exists())
                .andExpect(jsonPath("$.details.fields.phone").exists())
                .andExpect(jsonPath("$.details.fields.password").exists());
    }

    // ---- FG-H4: giriş, yenileme, token türü ayrımı ------------------------------------------------------------------

    @Test
    void loginRefreshRotationAndLogout() throws Exception {
        postPublic("/api/portal/auth/login", Map.of("email", OWNER_EMAIL, "password", "yanlis-parola"))
                .andExpect(status().isUnauthorized());
        JsonNode login = body(postPublic("/api/portal/auth/login", Map.of("email", OWNER_EMAIL.toUpperCase(), "password", PASSWORD))
                .andExpect(status().isOk()));
        String refresh = login.get("refreshToken").asText();

        JsonNode rotated = body(postPublic("/api/portal/auth/refresh", Map.of("refreshToken", refresh)).andExpect(status().isOk()));
        String access = rotated.get("accessToken").asText();
        getJson(access, "/api/portal/auth/me").andExpect(status().isOk()).andExpect(jsonPath("$.email").value(OWNER_EMAIL));

        // Kullanılmış token tekrar gelirse aile iptal edilir: yeni token da geçersizleşir.
        postPublic("/api/portal/auth/refresh", Map.of("refreshToken", refresh)).andExpect(status().isUnauthorized());
        postPublic("/api/portal/auth/refresh", Map.of("refreshToken", rotated.get("refreshToken").asText()))
                .andExpect(status().isUnauthorized());

        postJson(access, "/api/portal/auth/logout", Map.of()).andExpect(status().isNoContent());
        getJson(access, "/api/portal/auth/me").andExpect(status().isUnauthorized());
    }

    @Test
    void ownerTokenCannotUseStaffApiAndStaffTokenCannotUsePortal() throws Exception {
        String staff = token(ORG_A_CODE, EMAIL_RECEPTION_A1);
        getJson(owner, BRANCH_A1_S1.toString(), "/api/v1/clients").andExpect(status().isUnauthorized());
        getJson(owner, "/api/v1/appointments").andExpect(status().isUnauthorized());
        getJson(owner, "/api/auth/me").andExpect(status().isUnauthorized());
        getJson(staff, "/api/portal/pets").andExpect(status().isUnauthorized());
        getJson(staff, "/api/portal/auth/me").andExpect(status().isUnauthorized());
        mvc.perform(MockMvcRequestBuilders.get("/api/portal/pets")).andExpect(status().isUnauthorized());
        // Sahip hesabının organizasyondaki kullanıcısı personel girişi de yapamaz (parolası yoktur).
        mvc.perform(MockMvcRequestBuilders.post("/api/auth/sign-in").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", OWNER_EMAIL, "password", PASSWORD))))
                .andExpect(status().isUnauthorized());
    }

    // ---- FG-H1 / FG-H3 / FOG-13 -------------------------------------------------------------------------------------

    @Test
    void ownerSeesOnlyOwnAnimalsAcrossOrganizations() throws Exception {
        assertThat(ids(body(getJson(owner, "/api/portal/pets").andExpect(status().isOk()))))
                .containsExactlyInAnyOrder(ANIMAL_A.toString(), ANIMAL_DECEASED.toString(), ANIMAL_B.toString());
        assertThat(ids(body(getJson(stranger, "/api/portal/pets").andExpect(status().isOk()))))
                .containsExactly(STRANGER_ANIMAL.toString());
    }

    @Test
    void foreignRecordsByIdAre404() throws Exception {
        getJson(owner, "/api/portal/pets/" + STRANGER_ANIMAL).andExpect(status().isNotFound());
        getJson(stranger, "/api/portal/pets/" + ANIMAL_A).andExpect(status().isNotFound());
        getJson(stranger, "/api/portal/pets/" + ANIMAL_B).andExpect(status().isNotFound());
        getJson(owner, "/api/portal/invoices/" + STRANGER_INVOICE).andExpect(status().isNotFound());
        getJson(stranger, "/api/portal/invoices/" + INVOICE_A).andExpect(status().isNotFound());
        postJson(owner, "/api/portal/appointments/" + STRANGER_APPOINTMENT + "/cancel", Map.of()).andExpect(status().isNotFound());
        getJson(stranger, "/api/portal/organizations/" + ORG_B + "/booking-options").andExpect(status().isNotFound());
        assertThat(ClinicalTestData.appointmentStatus(superUserDataSource(), STRANGER_APPOINTMENT)).isEqualTo("BOOKED");
    }

    @Test
    void petProfileHasVisitSummaryWithoutInternalNotesVaccinationsAndSchedule() throws Exception {
        ResultActions result = getJson(owner, "/api/portal/pets/" + ANIMAL_A).andExpect(status().isOk());
        String raw = result.andReturn().getResponse().getContentAsString();
        assertThat(raw).doesNotContain(SECRET).doesNotContain("LOT-1");

        JsonNode pet = body(result);
        assertThat(pet.get("pet").get("name").asText()).isEqualTo("Pamuk");
        JsonNode visits = pet.get("visits");
        assertThat(visits).hasSize(1); // açık muayene gösterilmez
        JsonNode visit = visits.get(0);
        assertThat(visit.get("id").asText()).isEqualTo(ENCOUNTER_CLOSED.toString());
        assertThat(visit.get("complaint").asText()).isEqualTo("Kaşıntı");
        assertThat(visit.get("diagnosis").asText()).isEqualTo("Alerjik dermatit");
        assertThat(visit.get("treatmentPlan").asText()).isEqualTo("Şampuan ve kontrol");
        assertThat(visit.get("veterinarianName").asText()).isEqualTo("Portal Hekim");
        assertThat(visit.get("clinicName").asText()).isNotBlank();
        assertThat(visit.get("procedures").get(0).asText()).isEqualTo("Deri kazıntısı");
        assertThat(visit.get("medications").get(0).get("name").asText()).isEqualTo("Antihistaminik");
        assertThat(visit.has("vetNotes")).isFalse();

        assertThat(pet.get("vaccinations").get(0).get("vaccineName").asText()).isEqualTo("Kuduz");
        String due = LocalDate.now(ISTANBUL).plusDays(10).toString();
        assertThat(pet.get("schedule").get("nextDue").get("dueAt").asText()).isEqualTo(due);
        assertThat(pet.get("schedule").get("otherVaccines").get(0).get("nextDueAt").asText()).isEqualTo(due);

        // FG-H3: listedeki "sonraki aşı" profildeki takvimle aynıdır.
        JsonNode list = body(getJson(owner, "/api/portal/pets").andExpect(status().isOk()));
        for (JsonNode p : list) {
            if (p.get("id").asText().equals(ANIMAL_A.toString())) {
                assertThat(p.get("nextVaccineAt").asText()).isEqualTo(due);
            }
        }
    }

    @Test
    void clinicsShowContactInfoOfLinkedOrganizationsOnly() throws Exception {
        JsonNode clinics = body(getJson(owner, "/api/portal/clinics").andExpect(status().isOk()));
        Map<String, List<String>> branches = new HashMap<>();
        clinics.forEach(c -> {
            List<String> ids = new ArrayList<>();
            c.get("branches").forEach(b -> ids.add(b.get("id").asText()));
            branches.put(c.get("organizationId").asText(), ids);
        });
        assertThat(branches.keySet()).containsExactlyInAnyOrder(ORG_A.toString(), ORG_B.toString());
        // Kartın erişimi A1 klinik grubunda: kardeş şube görünür, başka grup (A2) görünmez.
        assertThat(branches.get(ORG_A.toString())).contains(BRANCH_A1_S1.toString(), BRANCH_A1_S2.toString())
                .doesNotContain(BRANCH_A2_S1.toString());
        assertThat(branches.get(ORG_B.toString())).containsExactly(BRANCH_B1_S1.toString());

        JsonNode strangerClinics = body(getJson(stranger, "/api/portal/clinics").andExpect(status().isOk()));
        assertThat(strangerClinics).hasSize(1);
        assertThat(strangerClinics.get(0).get("organizationId").asText()).isEqualTo(ORG_A.toString());
    }

    // ---- FG-H2 / FG-E4: uygun saat → talep → onay → iptal ------------------------------------------------------------

    @Test
    void ownerPicksFreeSlotRequestsAppointmentAndCancelsIt() throws Exception {
        JsonNode options = body(getJson(owner, "/api/portal/organizations/" + ORG_A + "/booking-options").andExpect(status().isOk()));
        assertThat(ids(options.get("branches"))).contains(BRANCH_A1_S1.toString());
        assertThat(ids(options.get("services"))).contains(SERVICE_A.toString());
        boolean vetAtBranch = false;
        for (JsonNode v : options.get("veterinarians")) {
            vetAtBranch |= v.get("id").asText().equals(VET.toString()) && v.get("clinicId").asText().equals(BRANCH_A1_S1.toString());
        }
        assertThat(vetAtBranch).isTrue();

        List<String> before = slots(owner, DAY);
        assertThat(before).isNotEmpty();
        String slot = before.get(0);

        JsonNode created = body(requestAppointment(owner, ANIMAL_A, slot, "İştahı azaldı").andExpect(status().isCreated()));
        assertThat(created.get("status").asText()).isEqualTo("REQUESTED");
        assertThat(created.get("bookingChannel").asText()).isEqualTo("MOBILE");
        assertThat(created.get("serviceId").asText()).isEqualTo(SERVICE_A.toString());
        assertThat(created.get("serviceName").asText()).isEqualTo("Portal Muayene");
        assertThat(created.get("note").asText()).isEqualTo("İştahı azaldı");
        assertThat(created.get("startsAt").asText()).isEqualTo(slot);
        String id = created.get("id").asText();

        assertThat(slots(owner, DAY)).doesNotContain(slot);
        // Aynı saati başka sahip isteyemez (talep de saati tutar).
        requestAppointment(stranger, STRANGER_ANIMAL, slot, null).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("SLOT_UNAVAILABLE"));

        JsonNode mine = body(getJson(owner, "/api/portal/appointments").andExpect(status().isOk()));
        assertThat(ids(mine)).contains(id).doesNotContain(STRANGER_APPOINTMENT.toString());
        assertThat(raw(getJson(owner, "/api/portal/appointments"))).doesNotContain("internalNotes");

        // Klinik onaylar; sahip iptal eder (gerekçe verilmezse varsayılan yazılır).
        String staff = token(ORG_A_CODE, EMAIL_RECEPTION_A1);
        postJson(staff, BRANCH_A1_S1.toString(), "/api/v1/appointments/" + id + "/confirm", Map.of()).andExpect(status().isOk())
                .andExpect(jsonPath("$.serviceId").value(SERVICE_A.toString()));
        JsonNode cancelled = body(postJson(owner, "/api/portal/appointments/" + id + "/cancel", Map.of()).andExpect(status().isOk()));
        assertThat(cancelled.get("status").asText()).isEqualTo("CANCELLED");
        assertThat(cancelled.get("cancellationReason").asText()).isEqualTo("Hayvan sahibi tarafından iptal edildi");
        postJson(owner, "/api/portal/appointments/" + id + "/cancel", Map.of()).andExpect(status().isConflict());
        assertThat(slots(owner, DAY)).contains(slot);
    }

    @Test
    void requestRulesDeceased409ForeignAnimal404MissingService400() throws Exception {
        String slot = slots(owner, DAY).get(4);
        requestAppointment(owner, ANIMAL_DECEASED, slot, null).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PATIENT_DECEASED"));
        requestAppointment(owner, STRANGER_ANIMAL, slot, null).andExpect(status().isNotFound());

        Map<String, Object> noService = requestBody(ORG_A, ANIMAL_A, slot, null);
        noService.remove("serviceId");
        postJson(owner, "/api/portal/appointments", noService).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.fields.serviceId").exists());
        postJson(stranger, "/api/portal/appointments", requestBody(ORG_B, STRANGER_ANIMAL, slot, null))
                .andExpect(status().isNotFound());
    }

    @Test
    void concurrentRequestsForTheSameSlotOnlyOneSucceeds() throws Exception {
        String slot = slots(owner, RACE_DAY).get(0);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Callable<Integer>> calls = List.of(
                    () -> { start.await(); return requestAppointment(owner, ANIMAL_A, slot, null).andReturn().getResponse().getStatus(); },
                    () -> { start.await(); return requestAppointment(stranger, STRANGER_ANIMAL, slot, null).andReturn().getResponse().getStatus(); });
            List<Future<Integer>> futures = new ArrayList<>();
            calls.forEach(c -> futures.add(pool.submit(c)));
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> f : futures) {
                statuses.add(f.get());
            }
            assertThat(statuses).containsExactlyInAnyOrder(201, 409);
        } finally {
            pool.shutdownNow();
        }
    }

    /** Personel isteğinde hizmet opsiyoneldir ve yanıtta döner; başka organizasyonun hizmeti 422. */
    @Test
    void staffAppointmentAcceptsOptionalServiceId() throws Exception {
        String staff = token(ORG_A_CODE, EMAIL_RECEPTION_A1);
        String branch = BRANCH_A1_S1.toString();
        OffsetDateTime start = LocalDate.of(2035, 5, 9).atTime(10, 0).atZone(ISTANBUL).toOffsetDateTime();
        Map<String, Object> body = new HashMap<>(Map.of("animalId", ANIMAL_A, "startsAt", start.toString(),
                "endsAt", start.plusMinutes(30).toString(), "serviceId", SERVICE_A));
        postJson(staff, branch, "/api/v1/appointments", body).andExpect(status().isCreated())
                .andExpect(jsonPath("$.serviceId").value(SERVICE_A.toString()))
                .andExpect(jsonPath("$.serviceName").value("Portal Muayene"));

        body.remove("serviceId");
        body.put("startsAt", start.plusHours(1).toString());
        body.put("endsAt", start.plusHours(1).plusMinutes(30).toString());
        postJson(staff, branch, "/api/v1/appointments", body).andExpect(status().isCreated())
                .andExpect(jsonPath("$.serviceId").doesNotExist());

        body.put("serviceId", SERVICE_B);
        body.put("startsAt", start.plusHours(2).toString());
        body.put("endsAt", start.plusHours(2).plusMinutes(30).toString());
        postJson(staff, branch, "/api/v1/appointments", body).andExpect(status().isUnprocessableEntity());
    }

    // ---- FG-H3: faturalar ---------------------------------------------------------------------------------------------

    @Test
    void invoicesListAndDetailWithTotals() throws Exception {
        JsonNode list = body(getJson(owner, "/api/portal/invoices").andExpect(status().isOk()));
        assertThat(ids(list)).containsExactly(INVOICE_A.toString());
        JsonNode detail = body(getJson(owner, "/api/portal/invoices/" + INVOICE_A).andExpect(status().isOk()));
        assertThat(detail.get("invoice").get("invoiceNo").asText()).isEqualTo("F-PT30-1");
        assertThat(detail.get("subtotal").decimalValue()).isEqualByComparingTo("200");
        assertThat(detail.get("discountTotal").decimalValue()).isEqualByComparingTo("20");
        assertThat(detail.get("taxTotal").decimalValue()).isEqualByComparingTo("36");
        assertThat(detail.get("invoice").get("total").decimalValue()).isEqualByComparingTo("216");
        assertThat(detail.get("lines")).hasSize(1);
    }

    // ---- FG-I1 / FG-I2: bildirim, tercih, push cihazı -----------------------------------------------------------------

    @Test
    void notificationsAreMergedAcrossOrganizationsAndOnlyOwnCanBeMarkedRead() throws Exception {
        // Diğer testlerin (onay/iptal) ürettiği bildirimlerden önce gelsinler diye zamanları ileri alınır.
        UUID inA = notification(ORG_A, OWNER_EMAIL, "Randevunuz onaylandı", 1);
        UUID inB = notification(ORG_B, OWNER_EMAIL, "Aşı hatırlatması", 2);
        UUID strangers = notification(ORG_A, STRANGER_EMAIL, "Yabancı", 3);

        JsonNode page = body(getJson(owner, "/api/portal/notifications").andExpect(status().isOk()));
        List<String> items = ids(page.get("content"));
        assertThat(items.subList(0, 2)).containsExactly(inB.toString(), inA.toString());
        assertThat(items).doesNotContain(strangers.toString());
        assertThat(page.get("content").get(0).get("organizationId").asText()).isEqualTo(ORG_B.toString());
        assertThat(body(getJson(owner, "/api/portal/notifications/unread-count")).get("unreadCount").asLong())
                .isGreaterThanOrEqualTo(2);

        mvc.perform(MockMvcRequestBuilders.patch("/api/portal/notifications/" + inB + "/read").header("Authorization", "Bearer " + owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.readAt").exists());
        mvc.perform(MockMvcRequestBuilders.patch("/api/portal/notifications/" + strangers + "/read").header("Authorization", "Bearer " + owner))
                .andExpect(status().isNotFound());
        assertThat(ids(body(getJson(owner, "/api/portal/notifications?unreadOnly=true")).get("content")))
                .contains(inA.toString()).doesNotContain(inB.toString());
        assertThat(body(postJson(owner, "/api/portal/notifications/read-all", Map.of())).get("updated").asInt())
                .isGreaterThanOrEqualTo(1);
        assertThat(ids(body(getJson(owner, "/api/portal/notifications?unreadOnly=true")).get("content")))
                .doesNotContain(inA.toString());
        assertThat(ClinicalTestData.text(superUserDataSource(),
                "SELECT read_at IS NULL FROM vet.notification_outbox WHERE id = ?", strangers)).isEqualTo("t");
    }

    @Test
    void preferencesApplyToEveryLinkedOrganization() throws Exception {
        JsonNode prefs = body(mvc.perform(MockMvcRequestBuilders.put("/api/portal/notifications/preferences")
                        .header("Authorization", "Bearer " + owner).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("preferences", List.of(
                                Map.of("type", "APPOINTMENT_CONFIRMED", "channel", "PUSH", "enabled", false))))))
                .andExpect(status().isOk()));
        boolean pushOff = false;
        for (JsonNode p : prefs) {
            if (p.get("type").asText().equals("APPOINTMENT_CONFIRMED")) {
                for (JsonNode ch : p.get("channels")) {
                    pushOff |= ch.get("channel").asText().equals("PUSH") && !ch.get("enabled").asBoolean();
                }
            }
            assertThat(p.get("type").asText()).isNotEqualTo("STOCK_LOW");
        }
        assertThat(pushOff).isTrue();
        assertThat(ClinicalTestData.count(superUserDataSource(), """
                SELECT count(*) FROM vet.notification_preferences p
                JOIN vet.owner_account_links l ON l.organization_id = p.organization_id AND l.app_user_id = p.user_id
                JOIN vet.owner_accounts a ON a.id = l.owner_account_id
                WHERE a.email = ? AND p.notification_type = 'APPOINTMENT_CONFIRMED' AND p.channel = 'PUSH' AND NOT p.is_enabled
                """, OWNER_EMAIL)).isEqualTo(2);
    }

    @Test
    void pushDeviceIsRegisteredForEveryLinkedUserAndRemovedOnLogout() throws Exception {
        String device = "ExponentPushToken[portal-test-device]";
        postJson(owner, "/api/portal/notifications/devices", Map.of("expoPushToken", device, "platform", "android"))
                .andExpect(status().isNoContent());
        postJson(owner, "/api/portal/notifications/devices", Map.of("expoPushToken", "bozuk", "platform", "android"))
                .andExpect(status().isBadRequest());
        assertThat(ClinicalTestData.count(superUserDataSource(),
                "SELECT count(*) FROM vet.push_devices WHERE expo_push_token = ?", device)).isEqualTo(2);

        mvc.perform(MockMvcRequestBuilders.delete("/api/portal/notifications/devices/{token}", device)
                .header("Authorization", "Bearer " + stranger)).andExpect(status().isNotFound());
        mvc.perform(MockMvcRequestBuilders.delete("/api/portal/notifications/devices/{token}", device)
                .header("Authorization", "Bearer " + owner)).andExpect(status().isNoContent());
        assertThat(ClinicalTestData.count(superUserDataSource(),
                "SELECT count(*) FROM vet.push_devices WHERE expo_push_token = ?", device)).isZero();
    }

    // ---- yardımcılar -------------------------------------------------------------------------------------------------

    private ResultActions register(String fullName, String email, String phone) throws Exception {
        return register(fullName, email, phone, PASSWORD);
    }

    private ResultActions register(String fullName, String email, String phone, String password) throws Exception {
        return postPublic("/api/portal/auth/register",
                Map.of("fullName", fullName, "email", email, "phone", phone, "password", password));
    }

    private ResultActions postPublic(String url, Object body) throws Exception {
        return mvc.perform(MockMvcRequestBuilders.post(url).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private List<String> slots(String token, LocalDate date) throws Exception {
        JsonNode availability = body(getJson(token, "/api/portal/availability?organizationId=" + ORG_A + "&clinicId=" + BRANCH_A1_S1
                + "&veterinarianId=" + VET + "&serviceId=" + SERVICE_A + "&date=" + date).andExpect(status().isOk()));
        List<String> result = new ArrayList<>();
        availability.get("slots").forEach(s -> result.add(s.get("startsAt").asText()));
        return result;
    }

    private ResultActions requestAppointment(String token, UUID animal, String startsAt, String note) throws Exception {
        return postJson(token, "/api/portal/appointments", requestBody(ORG_A, animal, startsAt, note));
    }

    private static Map<String, Object> requestBody(UUID org, UUID animal, String startsAt, String note) {
        Map<String, Object> body = new HashMap<>();
        body.put("organizationId", org);
        body.put("clinicId", BRANCH_A1_S1);
        body.put("veterinarianId", VET);
        body.put("serviceId", SERVICE_A);
        body.put("animalId", animal);
        body.put("startsAt", startsAt);
        body.put("note", note);
        return body;
    }

    /** Bildirim modülünün teslim ettiği uygulama içi satır (IN_APP / SENT); minutesAhead sıralamayı belirler. */
    private UUID notification(UUID org, String ownerEmail, String title, int minutesAhead) {
        UUID id = UUID.randomUUID();
        ClinicalTestData.update(superUserDataSource(), """
                INSERT INTO vet.notification_outbox (id, organization_id, notification_type, channel, user_id, subject,
                    message_body, status, created_at)
                SELECT ?, l.organization_id, 'APPOINTMENT_CONFIRMED', 'IN_APP', l.app_user_id, ?, 'Gövde', 'SENT',
                       now() + make_interval(mins => ?)
                FROM vet.owner_account_links l JOIN vet.owner_accounts a ON a.id = l.owner_account_id
                WHERE l.organization_id = ? AND a.email = ?
                """, id, title, minutesAhead, org, ownerEmail);
        return id;
    }

    private String raw(ResultActions actions) throws Exception {
        return actions.andReturn().getResponse().getContentAsString();
    }

    private static List<String> ids(JsonNode array) {
        List<String> ids = new ArrayList<>();
        array.forEach(n -> ids.add(n.get("id").asText()));
        return ids;
    }
}
