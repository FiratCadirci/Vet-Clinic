package org.codeflow.veterineryproject.common.test;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.UUID;

import static org.codeflow.veterineryproject.common.test.TenantTestData.*;

/**
 * Hayvan sahibi portalı (V30) testlerinin verisi; sabit UUID'ler 0x30xxxx önekini kullanır.
 * Sahip "portal-owner@test.com" iki organizasyonda (OrgA A1-Şube1, OrgB B1-Şube1) aynı e-posta + farklı yazılmış
 * aynı telefonla kartı olan kişidir; "portal-stranger@test.com" OrgA'da başka bir sahiptir. Kendi hekimi
 * (kullanıcısız personel kaydı) A1-Şube1'de her gün 09:00–17:00 çalışır, böylece diğer IT'lerin hekimlerini etkilemez.
 * Klinik kayıtlar (kapanmış/açık muayene, aşı, fatura) süper kullanıcıyla, trigger'lar kapalıyken eklenir.
 */
public final class PortalTestData {

    public static final String OWNER_EMAIL = "portal-owner@test.com";
    /** Kayıtta girilen biçim; kartlarda "+90 555 300 00 01" ve "05553000001" olarak durur. */
    public static final String OWNER_PHONE = "0555 300 00 01";
    public static final String STRANGER_EMAIL = "portal-stranger@test.com";
    public static final String STRANGER_PHONE = "05553000002";
    /** Kayıt olduğunda kartı olmayan, kartı sonradan açılan sahip (girişte bağlanma). */
    public static final String LATE_EMAIL = "portal-late@test.com";
    public static final String LATE_PHONE = "05553000003";

    public static final UUID VET_STAFF = uuid(0x300001);
    public static final UUID VET = uuid(0x300002);
    public static final UUID SERVICE_A = uuid(0x300011);
    public static final UUID SERVICE_B = uuid(0x300012);

    public static final UUID CLIENT_A = uuid(0x300021);
    public static final UUID CLIENT_B = uuid(0x300022);
    public static final UUID STRANGER_CLIENT = uuid(0x300023);
    public static final UUID LATE_CLIENT = uuid(0x300024);

    public static final UUID ANIMAL_A = uuid(0x300031);
    public static final UUID ANIMAL_DECEASED = uuid(0x300032);
    public static final UUID ANIMAL_B = uuid(0x300033);
    public static final UUID STRANGER_ANIMAL = uuid(0x300034);
    public static final UUID LATE_ANIMAL = uuid(0x300035);

    public static final UUID ENCOUNTER_CLOSED = uuid(0x300041);
    public static final UUID ENCOUNTER_OPEN = uuid(0x300042);
    public static final UUID VACCINATION = uuid(0x300051);
    public static final UUID INVOICE_A = uuid(0x300061);
    public static final UUID STRANGER_INVOICE = uuid(0x300062);
    public static final UUID STRANGER_APPOINTMENT = uuid(0x300071);

    /** Ziyaret özetinde asla görünmemesi gereken hekim iç notu / öykü / kalem notu metinleri (FOG-13). */
    public static final String SECRET = "GIZLI-IC-NOT";

    private static final UUID[] ANIMALS = {ANIMAL_A, ANIMAL_DECEASED, ANIMAL_B, STRANGER_ANIMAL, LATE_ANIMAL};
    private static final UUID[] CLIENTS = {CLIENT_A, CLIENT_B, STRANGER_CLIENT, LATE_CLIENT};

    private static boolean seeded;

    private PortalTestData() {
    }

    public static synchronized void seed(DataSource superUser) {
        RegistrationTestData.seed(superUser);
        if (seeded) {
            return;
        }
        try (Connection c = superUser.getConnection()) {
            c.setAutoCommit(false);
            exec(c, "SET LOCAL session_replication_role = replica");
            exec(c, "INSERT INTO vet.staff_members (id, organization_id, full_name, is_active) VALUES (?, ?, 'Portal Hekim', true)", VET_STAFF, ORG_A);
            exec(c, "INSERT INTO vet.veterinarians (id, organization_id, staff_member_id, license_no, is_active) VALUES (?, ?, ?, 'LIC-PORTAL', true)", VET, ORG_A, VET_STAFF);
            for (int day = 0; day < 7; day++) {
                exec(c, """
                        INSERT INTO vet.veterinarian_working_hours
                            (organization_id, clinic_id, veterinarian_id, day_of_week, starts_at, ends_at, effective_from)
                        VALUES (?, ?, ?, ?, '09:00'::time, '17:00'::time, CURRENT_DATE - 30)
                        """, ORG_A, BRANCH_A1_S1, VET, day);
            }
            exec(c, "INSERT INTO vet.service_catalog (id, organization_id, code, name, duration_minutes, default_price) VALUES (?, ?, 'PORTAL-MUAYENE', 'Portal Muayene', 30, 500)", SERVICE_A, ORG_A);
            exec(c, "INSERT INTO vet.service_catalog (id, organization_id, code, name, duration_minutes, default_price) VALUES (?, ?, 'PORTAL-B', 'Portal B Hizmet', 30, 400)", SERVICE_B, ORG_B);

            client(c, CLIENT_A, ORG_A, BRANCH_A1_S1, "Portal Sahip", OWNER_EMAIL.toUpperCase(), "+90 555 300 00 01");
            client(c, CLIENT_B, ORG_B, BRANCH_B1_S1, "Portal Sahip B", OWNER_EMAIL, "05553000001");
            client(c, STRANGER_CLIENT, ORG_A, BRANCH_A1_S1, "Portal Yabancı", STRANGER_EMAIL, STRANGER_PHONE);
            animal(c, ANIMAL_A, ORG_A, BRANCH_A1_S1, CLIENT_A, "Pamuk", "DOG", null);
            animal(c, ANIMAL_DECEASED, ORG_A, BRANCH_A1_S1, CLIENT_A, "Boncuk", "CAT", "2024-01-01");
            animal(c, ANIMAL_B, ORG_B, BRANCH_B1_S1, CLIENT_B, "Karabaş", "DOG", null);
            animal(c, STRANGER_ANIMAL, ORG_A, BRANCH_A1_S1, STRANGER_CLIENT, "Yabancı Kedi", "CAT", null);

            exec(c, """
                    INSERT INTO vet.encounters (id, organization_id, clinic_id, animal_id, attending_vet_id, encounter_no, status,
                        started_at, ended_at, chief_complaint, history_text, examination_summary, assessment_text, treatment_plan, vet_notes)
                    VALUES (?, ?, ?, ?, ?, 'E-PT30-1', 'CLOSED', now() - interval '3 days', now() - interval '3 days' + interval '30 minutes',
                        'Kaşıntı', ?, ?, 'Alerjik dermatit', 'Şampuan ve kontrol', ?)
                    """, ENCOUNTER_CLOSED, ORG_A, BRANCH_A1_S1, ANIMAL_A, VET, SECRET + " öykü", SECRET + " muayene", SECRET + " hekim notu");
            exec(c, """
                    INSERT INTO vet.encounters (id, organization_id, clinic_id, animal_id, attending_vet_id, encounter_no, status,
                        started_at, chief_complaint, vet_notes)
                    VALUES (?, ?, ?, ?, ?, 'E-PT30-2', 'EXAMINATION', now(), 'Açık muayene', ?)
                    """, ENCOUNTER_OPEN, ORG_A, BRANCH_A1_S1, ANIMAL_A, VET, SECRET);
            exec(c, """
                    INSERT INTO vet.encounter_treatments (organization_id, encounter_id, item_type, name, dose, dose_unit, frequency_text, duration_days, notes)
                    VALUES (?, ?, 'MEDICATION', 'Antihistaminik', 1, 'tablet', 'Günde 2', 5, ?),
                           (?, ?, 'PROCEDURE', 'Deri kazıntısı', null, null, null, null, ?)
                    """, ORG_A, ENCOUNTER_CLOSED, SECRET, ORG_A, ENCOUNTER_CLOSED, SECRET);
            exec(c, """
                    INSERT INTO vet.vaccine_records (id, organization_id, animal_id, encounter_id, clinic_id, vaccine_name,
                        administered_at, administered_by, next_due_at, next_due_source, notes, batch_number)
                    VALUES (?, ?, ?, ?, ?, 'Kuduz', now() - interval '3 days', ?, CURRENT_DATE + 10, 'VET_OVERRIDE', ?, 'LOT-1')
                    """, VACCINATION, ORG_A, ANIMAL_A, ENCOUNTER_CLOSED, BRANCH_A1_S1, VET, SECRET);

            invoice(c, INVOICE_A, CLIENT_A, ANIMAL_A, "F-PT30-1");
            invoice(c, STRANGER_INVOICE, STRANGER_CLIENT, STRANGER_ANIMAL, "F-PT30-2");

            exec(c, """
                    INSERT INTO vet.appointments (id, organization_id, clinic_id, client_id, animal_id, appointment_no, status,
                        starts_at, ends_at, booking_channel)
                    VALUES (?, ?, ?, ?, ?, 'A-PT30-1', 'BOOKED', now() + interval '20 days', now() + interval '20 days 30 minutes', 'STAFF')
                    """, STRANGER_APPOINTMENT, ORG_A, BRANCH_A1_S1, STRANGER_CLIENT, STRANGER_ANIMAL);
            c.commit();
            seeded = true;
        } catch (SQLException ex) {
            throw new IllegalStateException("Portal test verisi yüklenemedi: " + ex.getMessage(), ex);
        }
    }

    /** Kliniğin, sahip kayıt olduktan sonra açtığı kart (OrgB): bir sonraki girişte hesaba bağlanmalıdır. */
    public static void lateCard(DataSource superUser) {
        try (Connection c = superUser.getConnection()) {
            c.setAutoCommit(false);
            exec(c, "SET LOCAL session_replication_role = replica");
            client(c, LATE_CLIENT, ORG_B, BRANCH_B1_S1, "Portal Geç", LATE_EMAIL, LATE_PHONE);
            animal(c, LATE_ANIMAL, ORG_B, BRANCH_B1_S1, LATE_CLIENT, "Geç Köpek", "DOG", null);
            c.commit();
        } catch (SQLException ex) {
            throw new IllegalStateException("Portal test verisi yüklenemedi: " + ex.getMessage(), ex);
        }
    }

    /** Hem bu sınıfın tohumladığı hem testlerin (kayıt, talep, bildirim, cihaz) oluşturduğu satırlar silinir. */
    public static synchronized void cleanup(DataSource superUser) {
        if (!seeded) {
            return;
        }
        try (Connection c = superUser.getConnection()) {
            c.setAutoCommit(false);
            exec(c, "SET LOCAL session_replication_role = replica");
            String ownerUsers = "SELECT app_user_id FROM vet.owner_account_links WHERE owner_account_id IN "
                    + "(SELECT id FROM vet.owner_accounts WHERE email LIKE 'portal-%@test.com')";
            exec(c, "DELETE FROM vet.push_devices WHERE user_id IN (" + ownerUsers + ")");
            exec(c, "DELETE FROM vet.notification_outbox WHERE user_id IN (" + ownerUsers + ")");
            exec(c, "DELETE FROM vet.notification_preferences WHERE user_id IN (" + ownerUsers + ")");
            exec(c, "DELETE FROM vet.audit_logs WHERE actor_user_id IN (" + ownerUsers + ")");
            exec(c, "CREATE TEMP TABLE portal_owner_users ON COMMIT DROP AS " + ownerUsers);
            exec(c, "DELETE FROM vet.owner_accounts WHERE email LIKE 'portal-%@test.com'");
            exec(c, "DELETE FROM vet.owner_account_links WHERE app_user_id IN (SELECT app_user_id FROM portal_owner_users)");
            exec(c, "DELETE FROM vet.owner_refresh_tokens WHERE owner_account_id NOT IN (SELECT id FROM vet.owner_accounts)");
            for (UUID animal : ANIMALS) {
                exec(c, "DELETE FROM vet.appointment_status_history WHERE appointment_id IN (SELECT id FROM vet.appointments WHERE animal_id = ?)", animal);
                exec(c, "DELETE FROM vet.appointments WHERE animal_id = ?", animal);
                exec(c, "DELETE FROM vet.vaccine_records WHERE animal_id = ?", animal);
                exec(c, "DELETE FROM vet.encounter_treatments WHERE encounter_id IN (SELECT id FROM vet.encounters WHERE animal_id = ?)", animal);
                exec(c, "DELETE FROM vet.encounters WHERE animal_id = ?", animal);
                exec(c, "DELETE FROM vet.user_animal_access WHERE animal_id = ?", animal);
                exec(c, "DELETE FROM vet.animal_clinic_access WHERE animal_id = ?", animal);
                exec(c, "DELETE FROM vet.animal_owners WHERE animal_id = ?", animal);
                exec(c, "DELETE FROM vet.animals WHERE id = ?", animal);
            }
            for (UUID client : CLIENTS) {
                exec(c, "DELETE FROM vet.invoice_lines WHERE invoice_id IN (SELECT id FROM vet.invoices WHERE client_id = ?)", client);
                exec(c, "DELETE FROM vet.invoices WHERE client_id = ?", client);
                exec(c, "DELETE FROM vet.client_contacts WHERE client_id = ?", client);
                exec(c, "DELETE FROM vet.client_clinic_access WHERE client_id = ?", client);
                exec(c, "DELETE FROM vet.clients WHERE id = ?", client);
            }
            exec(c, "DELETE FROM vet.app_users WHERE id IN (SELECT app_user_id FROM portal_owner_users)");
            exec(c, "DELETE FROM vet.appointment_status_history WHERE appointment_id IN (SELECT id FROM vet.appointments WHERE veterinarian_id = ?)", VET);
            exec(c, "DELETE FROM vet.appointments WHERE veterinarian_id = ?", VET);
            exec(c, "DELETE FROM vet.veterinarian_working_hours WHERE veterinarian_id = ?", VET);
            exec(c, "DELETE FROM vet.veterinarians WHERE id = ?", VET);
            exec(c, "DELETE FROM vet.staff_members WHERE id = ?", VET_STAFF);
            exec(c, "DELETE FROM vet.service_catalog WHERE code LIKE 'PORTAL-%'");
            c.commit();
            seeded = false;
        } catch (SQLException ex) {
            throw new IllegalStateException("Portal test verisi temizlenemedi: " + ex.getMessage(), ex);
        }
    }

    private static void client(Connection c, UUID id, UUID org, UUID branch, String name, String email, String phone)
            throws SQLException {
        exec(c, "INSERT INTO vet.clients (id, organization_id, display_name, first_name, last_name) VALUES (?, ?, ?, ?, 'Test')",
                id, org, name, name);
        exec(c, "INSERT INTO vet.client_contacts (organization_id, client_id, contact_type, contact_value, is_primary) VALUES (?, ?, 'EMAIL', ?, true)",
                org, id, email);
        exec(c, "INSERT INTO vet.client_contacts (organization_id, client_id, contact_type, contact_value, is_primary) VALUES (?, ?, 'PHONE', ?, true)",
                org, id, phone);
        exec(c, "INSERT INTO vet.client_clinic_access (organization_id, client_id, clinic_id) VALUES (?, ?, ?)", org, id, branch);
    }

    private static void animal(Connection c, UUID id, UUID org, UUID branch, UUID client, String name, String species,
                               String deceasedAt) throws SQLException {
        exec(c, "INSERT INTO vet.animals (id, organization_id, patient_no, name, species_id, sex, deceased_at) "
                        + "VALUES (?, ?, ?, ?, (SELECT id FROM vet.species WHERE code = ?), 'FEMALE', ?::date)",
                id, org, "PT30-" + Integer.toHexString(id.hashCode()), name, species, deceasedAt);
        exec(c, "INSERT INTO vet.animal_owners (organization_id, animal_id, client_id, relationship_type, is_primary_contact) VALUES (?, ?, ?, 'OWNER', true)",
                org, id, client);
        exec(c, "INSERT INTO vet.animal_clinic_access (organization_id, animal_id, clinic_id) VALUES (?, ?, ?)", org, id, branch);
    }

    private static void invoice(Connection c, UUID id, UUID client, UUID animal, String number) throws SQLException {
        exec(c, """
                INSERT INTO vet.invoices (id, organization_id, clinic_id, client_id, animal_id, invoice_no, status, issued_at)
                VALUES (?, ?, ?, ?, ?, ?, 'ISSUED', now() - interval '1 day')
                """, id, ORG_A, BRANCH_A1_S1, client, animal, number);
        exec(c, """
                INSERT INTO vet.invoice_lines (organization_id, invoice_id, line_no, line_type, description, quantity, unit_price, discount_rate, discount_amount, tax_rate)
                VALUES (?, ?, 1, 'OTHER', 'Muayene', 2, 100, 10, 20, 20)
                """, ORG_A, id);
    }

    private static void exec(Connection c, String sql, Object... params) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < params.length; i++) {
                ps.setObject(i + 1, params[i]);
            }
            ps.execute();
        }
    }
}
