package org.codeflow.veterineryproject.portal.repository;

import org.codeflow.veterineryproject.portal.dto.PortalBranchResponse;
import org.codeflow.veterineryproject.portal.dto.PortalInvoiceDetailResponse;
import org.codeflow.veterineryproject.portal.dto.PortalInvoiceSummaryResponse;
import org.codeflow.veterineryproject.portal.dto.PortalPetResponse;
import org.codeflow.veterineryproject.portal.dto.PortalVisitResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Portal okumaları. Sahibin tenant bağlamında (organizasyon + oradaki app_user) RLS altında çalışır; RLS'e ek olarak
 * her sorgu sahipliği açıkça süzer (user_animal_access / clients.app_user_id). Böylece personel hesabı da olan bir
 * sahip bile portalda yalnız kendi kayıtlarını görür. Tıbbi iç notlar (vet_notes, öykü, kalem notları) seçilmez.
 */
@Repository
public class PortalReadRepository {

    /** Sahibin bu organizasyondaki müşteri kartı (her organizasyonda en çok bir tane). */
    public record ClientCard(UUID id, String displayName) {
    }

    /** Kapanmış muayenenin tedavi kalemi (notlar hariç). */
    public record TreatmentRow(UUID encounterId, String itemType, String name, BigDecimal dose, String doseUnit,
                               String route, String frequency, Integer durationDays) {
    }

    private static final String PET_SELECT = """
            select a.id, a.organization_id, o.name as organization_name, a.name, s.code as species_code,
                   s.name as species_name, b.name as breed_name, a.sex, a.birth_date, a.deceased_at,
                   (select string_agg(ai.identifier_value, ', ' order by ai.identifier_value) from vet.animal_identifiers ai
                     where ai.organization_id = a.organization_id and ai.animal_id = a.id
                       and ai.identifier_type = 'MICROCHIP') as microchip_no,
                   (select string_agg(al.substance, ', ' order by al.substance) from vet.animal_allergies al
                     where al.organization_id = a.organization_id and al.animal_id = a.id
                       and al.is_active and al.resolved_at is null) as allergies
            from vet.animals a
            join vet.user_animal_access ua on ua.organization_id = a.organization_id and ua.animal_id = a.id
                 and ua.user_id = ? and ua.revoked_at is null
            join vet.organizations o on o.id = a.organization_id
            join vet.species s on s.id = a.species_id
            left join vet.breeds b on b.species_id = a.species_id and b.id = a.breed_id
            """;

    private static final RowMapper<PortalPetResponse> PET_MAPPER = (rs, i) -> new PortalPetResponse(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class), rs.getString("organization_name"),
            rs.getString("name"), rs.getString("species_code"), rs.getString("species_name"), rs.getString("breed_name"),
            rs.getString("sex"), rs.getObject("birth_date", LocalDate.class), rs.getString("microchip_no"),
            rs.getString("allergies"), rs.getObject("deceased_at", LocalDate.class) != null, null);

    private static final String INVOICE_SELECT = """
            select i.id, i.organization_id, o.name as organization_name, i.invoice_no, cl.name as clinic_name, i.issued_at,
                   i.status, an.name as animal_name, i.currency, coalesce(t.grand_total, 0) as total,
                   coalesce((select sum(ip.applied_amount) from vet.invoice_payments ip
                              where ip.organization_id = i.organization_id and ip.invoice_id = i.id), 0) as paid
            from vet.invoices i
            join vet.organizations o on o.id = i.organization_id
            left join vet.v_invoice_totals t on t.organization_id = i.organization_id and t.invoice_id = i.id
            left join vet.clinics cl on cl.organization_id = i.organization_id and cl.id = i.clinic_id
            left join vet.animals an on an.organization_id = i.organization_id and an.id = i.animal_id
            where i.client_id = ? and i.invoice_type = 'SALES' and i.status in ('ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE')
            """;

    private static final RowMapper<PortalInvoiceSummaryResponse> INVOICE_MAPPER = (rs, i) -> new PortalInvoiceSummaryResponse(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class), rs.getString("organization_name"),
            rs.getString("invoice_no"), rs.getString("clinic_name"), rs.getObject("issued_at", OffsetDateTime.class),
            rs.getString("status"), rs.getString("animal_name"), rs.getString("currency"), rs.getBigDecimal("total"),
            rs.getBigDecimal("paid"));

    private final JdbcTemplate jdbc;

    public PortalReadRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<ClientCard> clientCard(UUID appUserId) {
        return jdbc.query("select id, display_name from vet.clients where app_user_id = ? and is_active",
                (rs, i) -> new ClientCard(rs.getObject("id", UUID.class), rs.getString("display_name")), appUserId)
                .stream().findFirst();
    }

    public List<PortalPetResponse> pets(UUID appUserId) {
        return jdbc.query(PET_SELECT + " order by lower(a.name), a.id", PET_MAPPER, appUserId);
    }

    public Optional<PortalPetResponse> pet(UUID appUserId, UUID animalId) {
        return jdbc.query(PET_SELECT + " where a.id = ?", PET_MAPPER, appUserId, animalId).stream().findFirst();
    }

    /** Ziyaret özetleri: yalnız kapanmış muayeneler, yeniden eskiye. */
    public List<PortalVisitResponse> visits(UUID animalId) {
        return jdbc.query("""
                select e.id, e.started_at, cl.name as clinic_name, sm.full_name as vet_name, e.chief_complaint,
                       e.assessment_text, e.treatment_plan,
                       (select w.weight_kg from vet.animal_weights w
                         where w.organization_id = e.organization_id and w.animal_id = e.animal_id
                           and w.measured_at >= e.started_at - interval '12 hours'
                           and w.measured_at <= coalesce(e.ended_at, e.started_at) + interval '12 hours'
                         order by w.measured_at desc limit 1) as weight_kg
                from vet.encounters e
                left join vet.clinics cl on cl.organization_id = e.organization_id and cl.id = e.clinic_id
                left join vet.veterinarians v on v.organization_id = e.organization_id and v.id = e.attending_vet_id
                left join vet.staff_members sm on sm.organization_id = v.organization_id and sm.id = v.staff_member_id
                where e.animal_id = ? and e.status = 'CLOSED'
                order by e.started_at desc, e.id
                """, (rs, i) -> new PortalVisitResponse(rs.getObject("id", UUID.class),
                rs.getObject("started_at", OffsetDateTime.class), rs.getString("clinic_name"), rs.getString("vet_name"),
                rs.getString("chief_complaint"), rs.getString("assessment_text"), rs.getString("treatment_plan"),
                rs.getBigDecimal("weight_kg"), List.of(), List.of()), animalId);
    }

    public List<TreatmentRow> treatments(List<UUID> encounterIds) {
        if (encounterIds.isEmpty()) {
            return List.of();
        }
        return jdbc.query("""
                select encounter_id, item_type, name, dose, dose_unit, route, frequency_text, duration_days
                from vet.encounter_treatments where encounter_id = any (?) order by performed_at, id
                """, (rs, i) -> new TreatmentRow(rs.getObject("encounter_id", UUID.class), rs.getString("item_type"),
                rs.getString("name"), rs.getBigDecimal("dose"), rs.getString("dose_unit"), rs.getString("route"),
                rs.getString("frequency_text"), rs.getObject("duration_days", Integer.class)),
                (Object) encounterIds.toArray(UUID[]::new));
    }

    /**
     * Sahibin görebildiği aktif şubeler (V30 owner_select_clinics: kartının erişimi olan klinik grupları).
     * Açık süzgeç, personel rolü de olan sahibin personel görünürlüğünü portala taşımaz.
     */
    public List<PortalBranchResponse> branches() {
        return jdbc.query("""
                select id, name, phone, email, concat_ws(', ', nullif(address_line, ''), nullif(district, ''), nullif(city, '')) as address
                from vet.clinics
                where is_active and vet.current_owner_has_clinic_group_access(organization_id, id)
                order by lower(name), id
                """, (rs, i) -> new PortalBranchResponse(rs.getObject("id", UUID.class), rs.getString("name"),
                rs.getString("phone"), rs.getString("email"), emptyToNull(rs.getString("address"))));
    }

    public List<PortalInvoiceSummaryResponse> invoices(UUID clientId) {
        return jdbc.query(INVOICE_SELECT + " order by i.issued_at desc nulls last, i.id", INVOICE_MAPPER, clientId);
    }

    public Optional<PortalInvoiceSummaryResponse> invoice(UUID clientId, UUID invoiceId) {
        return jdbc.query(INVOICE_SELECT + " and i.id = ?", INVOICE_MAPPER, clientId, invoiceId).stream().findFirst();
    }

    public List<PortalInvoiceDetailResponse.Line> invoiceLines(UUID invoiceId) {
        return jdbc.query("""
                select description, quantity, unit_price,
                       round(quantity * unit_price * discount_rate / 100, 2) as discount_amount, tax_amount, line_total
                from vet.invoice_lines where invoice_id = ? order by line_no
                """, (rs, i) -> new PortalInvoiceDetailResponse.Line(rs.getString("description"),
                rs.getBigDecimal("quantity"), rs.getBigDecimal("unit_price"), rs.getBigDecimal("discount_amount"),
                rs.getBigDecimal("tax_amount"), rs.getBigDecimal("line_total")), invoiceId);
    }

    /** Randevu oturumdaki sahibin kartına ait mi (portal iptalinde hangi organizasyonda olduğunu bulmak için). */
    public boolean ownsAppointment(UUID appUserId, UUID appointmentId) {
        return !jdbc.queryForList("""
                select 1 from vet.appointments a
                join vet.clients c on c.organization_id = a.organization_id and c.id = a.client_id
                where a.id = ? and c.app_user_id = ?
                """, appointmentId, appUserId).isEmpty();
    }

    private static String emptyToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
