# ER diyagramı

> `docs/scripts/gen-er.mjs` ile **veritabanından üretildi** (16.11.2026 00:44:58, şema `vet`, son migration V31). Elle düzenlemeyin.

Toplam **94 tablo**. RLS açık: **88**, `FORCE ROW LEVEL SECURITY`: **86**. FORCE olmayanlar (organizasyonsuz platform kataloğu ve oturum öncesi tablolar; erişim politikalar veya SECURITY DEFINER fonksiyonlarla): `breeds`, `commission_rules`, `permissions`, `platform_admin_access_log`, `platform_admins`, `platform_refresh_tokens`, `species`, `subscription_plans`.

Okuma kuralları:
- PK: birincil anahtar, FK: yabancı anahtar, UK: tek kolonlu benzersiz kısıt. Tırnak içindeki ad, FK'nin başka diyagramdaki hedef tablosudur.
- Her tablo için anahtar kolonlar ve en fazla 12 önemli kolon gösterilir; `created_at` gibi standart kolonlar gizlenir, gizlenen sayısı `ek_kolon` satırında yazar.
- Kiracıya ait **her tabloda** `organization_id → organizations.id` vardır. Çoğu FK, tenant tutarlılığı için bileşiktir: `(organization_id, x_id) → x(organization_id, id)`. Diyagramda asıl kolon (`x_id`) gösterilir. `organizations` ilişkisi yalnız ilk diyagramda çizilir.
- Para kolonları `numeric` (Java'da `BigDecimal`), zaman kolonları `timestamptz`.

## Veritabanı kuralları

| Tür | Ad | Tablo | Tanım |
|---|---|---|---|
| EXCLUDE | `ex_appointments_vet_no_overlap` | `appointments` | `EXCLUDE USING gist (organization_id WITH =, veterinarian_id WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&) WHERE (((veterinarian_id IS NOT NULL) AND ((status)::text = ANY ((ARRAY['BOOKED'::character varying, 'CONFIRMED'::character varying, 'CHECKED_IN'::character varying, 'IN_PROGRESS'::character varying])::text[]))))` |
| EXCLUDE | `ex_appointments_animal_no_overlap` | `appointments` | `EXCLUDE USING gist (organization_id WITH =, animal_id WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&) WHERE (((status)::text = ANY ((ARRAY['REQUESTED'::character varying, 'BOOKED'::character varying, 'CONFIRMED'::character varying, 'CHECKED_IN'::character varying, 'IN_PROGRESS'::character varying])::text[])))` |
| EXCLUDE | `ex_vet_working_hours_no_overlap` | `veterinarian_working_hours` | `EXCLUDE USING gist (organization_id WITH =, veterinarian_id WITH =, day_of_week WITH =, time_range(starts_at, ends_at, '[)'::text) WITH &&, daterange(effective_from, effective_to, '[]'::text) WITH &&) WHERE (is_active)` |
| Trigger | `trg_animal_owner_mobile_access` | `animal_owners` | `vet.grant_owner_user_animal_access()` |
| Trigger | `trg_animals_assign_initial_clinic_access` | `animals` | `vet.assign_new_record_to_current_clinic()` |
| Trigger | `trg_validate_appointment_working_hours` | `appointments` | `vet.validate_appointment_working_hours()` |
| Trigger | `trg_audit_logs_immutable` | `audit_logs` | `vet.prevent_audit_mutation()` |
| Trigger | `trg_clients_assign_initial_clinic_access` | `clients` | `vet.assign_new_record_to_current_clinic()` |
| Trigger | `trg_encounters_closed_immutable` | `encounters` | `vet.prevent_closed_encounter_change()` |
| Trigger | `trg_inventory_transaction_lines_immutable` | `inventory_transaction_lines` | `vet.prevent_posted_inventory_mutation()` |
| Trigger | `trg_a_inventory_stock_guard` | `inventory_transactions` | `vet.guard_inventory_stock_before_posting()` |
| Trigger | `trg_inventory_transactions_immutable` | `inventory_transactions` | `vet.prevent_posted_inventory_mutation()` |
| Trigger | `trg_invoice_lines_draft_only` | `invoice_lines` | `vet.guard_invoice_line_draft_only()` |
| Trigger | `trg_invoice_post_inventory_commission` | `invoices` | `vet.post_invoice_inventory_and_commission()` |

## 1. Organizasyon, şube, kullanıcı ve rol (organization, clinic, user, staff, auth)

14 tablo.

```mermaid
erDiagram
  organizations {
    uuid id PK
    varchar name
    varchar legal_name
    varchar tax_office
    varchar tax_number
    bpchar default_currency
    varchar timezone_name
    bool is_active
    int4 code UK
    varchar phone
    varchar email
    text address_line
    more ek_kolon "2 kolon daha"
  }
  clinic_groups {
    uuid id PK
    uuid organization_id FK
    varchar code
    varchar name
    bool is_active
    more ek_kolon "2 kolon daha"
  }
  clinics {
    uuid id PK
    uuid organization_id FK
    varchar code
    varchar name
    varchar phone
    varchar email
    bpchar country_code
    varchar city
    varchar district
    text address_line
    varchar postal_code
    uuid clinic_group_id FK
    more ek_kolon "4 kolon daha"
  }
  app_users {
    uuid id PK
    uuid organization_id FK
    varchar email
    text password_hash
    varchar display_name
    varchar phone
    bool is_active
    bool mfa_enabled
    timestamptz last_login_at
    bool must_change_password
    more ek_kolon "2 kolon daha"
  }
  roles {
    uuid id PK
    uuid organization_id FK
    varchar code
    varchar name
    text description
    bool is_system_role
    more ek_kolon "1 kolon daha"
  }
  permissions {
    uuid id PK
    varchar code UK
    text description
  }
  role_permissions {
    uuid organization_id PK, FK
    uuid role_id PK, FK
    uuid permission_id PK, FK
    more ek_kolon "1 kolon daha"
  }
  user_roles {
    uuid organization_id PK, FK
    uuid user_id PK, FK
    uuid role_id PK, FK
    timestamptz assigned_at
    uuid assigned_by FK
  }
  user_clinic_roles {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid clinic_id FK
    uuid role_id FK
    date valid_from
    date valid_to
    uuid assigned_by FK
    more ek_kolon "1 kolon daha"
  }
  staff_members {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar employee_no
    varchar full_name
    varchar job_title
    varchar phone
    varchar email
    varchar employment_type
    date start_date
    date end_date
    bool is_active
    more ek_kolon "2 kolon daha"
  }
  staff_clinic_assignments {
    uuid id PK
    uuid organization_id FK
    uuid staff_member_id FK
    uuid clinic_id FK
    bool is_primary
    date valid_from
    date valid_to
    more ek_kolon "1 kolon daha"
  }
  staff_invitations {
    uuid id PK
    uuid organization_id FK
    varchar email
    uuid role_id FK
    uuid_array clinic_ids
    varchar token_hash UK
    uuid invited_by FK
    timestamptz expires_at
    timestamptz accepted_at
    uuid accepted_user_id FK
    timestamptz revoked_at
    uuid revoked_by FK
    more ek_kolon "1 kolon daha"
  }
  veterinarians {
    uuid id PK
    uuid organization_id FK
    uuid staff_member_id FK
    varchar license_no
    varchar license_authority
    int2 graduation_year
    varchar specialty
    bool is_active
    more ek_kolon "2 kolon daha"
  }
  refresh_tokens {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar token_hash UK
    uuid token_family_id
    timestamptz expires_at
    timestamptz revoked_at
    varchar replaced_by_token_hash
    timestamptz last_used_at
    more ek_kolon "1 kolon daha"
  }
  organizations ||--o{ clinic_groups : "organization_id"
  organizations ||--o{ clinics : "organization_id"
  clinic_groups ||--o{ clinics : "clinic_group_id"
  organizations ||--o{ app_users : "organization_id"
  organizations ||--o{ roles : "organization_id"
  organizations ||--o{ role_permissions : "organization_id"
  permissions ||--o{ role_permissions : "permission_id"
  roles ||--o{ role_permissions : "role_id"
  organizations ||--o{ user_roles : "organization_id"
  app_users ||--o{ user_roles : "user_id"
  roles ||--o{ user_roles : "role_id"
  app_users |o--o{ user_roles : "assigned_by"
  organizations ||--o{ user_clinic_roles : "organization_id"
  app_users ||--o{ user_clinic_roles : "user_id"
  clinics ||--o{ user_clinic_roles : "clinic_id"
  roles ||--o{ user_clinic_roles : "role_id"
  app_users |o--o{ user_clinic_roles : "assigned_by"
  organizations ||--o{ staff_members : "organization_id"
  app_users |o--o{ staff_members : "user_id"
  organizations ||--o{ staff_clinic_assignments : "organization_id"
  staff_members ||--o{ staff_clinic_assignments : "staff_member_id"
  clinics ||--o{ staff_clinic_assignments : "clinic_id"
  organizations ||--o{ staff_invitations : "organization_id"
  roles ||--o{ staff_invitations : "role_id"
  app_users |o--o{ staff_invitations : "invited_by"
  app_users |o--o{ staff_invitations : "accepted_user_id"
  app_users |o--o{ staff_invitations : "revoked_by"
  organizations ||--o{ veterinarians : "organization_id"
  staff_members ||--o{ veterinarians : "staff_member_id"
  organizations ||--o{ refresh_tokens : "organization_id"
  app_users ||--o{ refresh_tokens : "user_id"
```

## 2. Platform, abonelik ve paket (platform, subscription)

6 tablo.

```mermaid
erDiagram
  platform_admins {
    uuid id PK
    varchar email UK
    text password_hash
    varchar display_name
    bool is_active
    timestamptz last_login_at
    more ek_kolon "2 kolon daha"
  }
  platform_refresh_tokens {
    uuid id PK
    uuid platform_admin_id FK
    varchar token_hash UK
    uuid token_family_id
    timestamptz expires_at
    timestamptz revoked_at
    varchar replaced_by_token_hash
    timestamptz last_used_at
    more ek_kolon "1 kolon daha"
  }
  platform_admin_access_log {
    int8 id PK
    uuid platform_admin_id FK
    varchar operation
    varchar table_name
    uuid organization_id
    text row_pk
    jsonb old_row
    jsonb new_row
    timestamptz occurred_at
  }
  subscription_plans {
    uuid id PK
    varchar code UK
    varchar name
    varchar billing_period
    numeric price
    bpchar currency
    int4 max_branches
    int4 max_users
    jsonb features
    bool is_active
    more ek_kolon "2 kolon daha"
  }
  organization_subscriptions {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid plan_id FK
    varchar status
    varchar billing_period
    numeric price_snapshot
    bpchar currency
    int4 max_branches_snapshot
    int4 max_users_snapshot
    timestamptz starts_at
    timestamptz current_period_start
    uuid created_by FK "app_users"
    more ek_kolon "6 kolon daha"
  }
  subscription_billing_events {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid subscription_id FK
    varchar event_no
    numeric amount
    bpchar currency
    varchar status
    varchar payment_mode
    timestamptz billing_period_start
    timestamptz billing_period_end
    timestamptz processed_at
    varchar provider_reference
    more ek_kolon "2 kolon daha"
  }
  platform_admins ||--o{ platform_refresh_tokens : "platform_admin_id"
  platform_admins ||--o{ platform_admin_access_log : "platform_admin_id"
  subscription_plans ||--o{ organization_subscriptions : "plan_id"
  organization_subscriptions ||--o{ subscription_billing_events : "subscription_id"
```

## 3. Müşteri ve hasta hayvan (client, animal)

17 tablo.

```mermaid
erDiagram
  clients {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar client_type
    varchar display_name
    uuid app_user_id FK "app_users"
    varchar first_name
    varchar last_name
    varchar company_name
    varchar tax_office
    varchar tax_number
    text identity_number_enc
    varchar preferred_channel
    more ek_kolon "5 kolon daha"
  }
  client_contacts {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK
    varchar contact_type
    varchar contact_value
    varchar label
    bool is_primary
    bool is_verified
    timestamptz verified_at
    more ek_kolon "1 kolon daha"
  }
  client_addresses {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK
    varchar address_type
    bpchar country_code
    varchar city
    varchar district
    varchar neighborhood
    varchar postal_code
    text address_line
    bool is_primary
    more ek_kolon "1 kolon daha"
  }
  client_clinic_access {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK
    uuid clinic_id FK "clinics"
    varchar access_level
    uuid granted_by FK "app_users"
    timestamptz granted_at
    timestamptz revoked_at
    text notes
  }
  consents {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK
    uuid animal_id FK
    uuid encounter_id FK "encounters"
    varchar consent_type
    varchar document_version
    varchar consent_status
    text consent_text
    varchar signed_by_name
    timestamptz signed_at
    uuid recorded_by FK "app_users"
    more ek_kolon "2 kolon daha"
  }
  animals {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar patient_no
    varchar name
    uuid species_id FK
    uuid breed_id FK
    varchar sex
    date birth_date
    bool birth_date_estimated
    varchar color
    text distinguishing_marks
    bool sterilized
    more ek_kolon "5 kolon daha"
  }
  animal_owners {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    uuid client_id FK
    varchar relationship_type
    bool is_primary_contact
    bool is_legal_owner
    date valid_from
    date valid_to
    text notes
    more ek_kolon "1 kolon daha"
  }
  animal_identifiers {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    varchar identifier_type
    varchar identifier_value
    date issued_at
    date expires_at
    varchar issuing_authority
    bool is_verified
    more ek_kolon "1 kolon daha"
  }
  animal_allergies {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    varchar substance
    text reaction
    varchar severity
    date onset_date
    date resolved_at
    bool is_active
    uuid recorded_by FK "app_users"
    more ek_kolon "1 kolon daha"
  }
  animal_weights {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    numeric weight_kg
    timestamptz measured_at
    varchar measurement_source
    text note
    uuid recorded_by FK "app_users"
    more ek_kolon "1 kolon daha"
  }
  animal_clinic_access {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    uuid clinic_id FK "clinics"
    varchar access_level
    uuid granted_by FK "app_users"
    timestamptz granted_at
    timestamptz revoked_at
    text notes
  }
  user_animal_access {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    uuid user_id FK "app_users"
    timestamptz granted_at
    timestamptz revoked_at
    varchar access_source
  }
  species {
    uuid id PK
    varchar code UK
    varchar name UK
    varchar scientific_name
    bool is_active
  }
  breeds {
    uuid id PK
    uuid species_id FK
    varchar name
    bool is_mixed
  }
  patient_number_counters {
    uuid organization_id PK, FK "organizations"
    int8 last_value
    more ek_kolon "1 kolon daha"
  }
  animal_care_schedules {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK
    varchar schedule_type
    uuid product_id FK "products"
    varchar title
    varchar dose_text
    varchar route
    varchar frequency_text
    int4 recurrence_interval_days
    date starts_on
    uuid created_by FK "app_users"
    more ek_kolon "5 kolon daha"
  }
  animal_care_schedule_events {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid schedule_id FK
    timestamptz due_at
    varchar status
    timestamptz completed_at
    uuid encounter_id FK "encounters"
    text notes
    more ek_kolon "1 kolon daha"
  }
  clients ||--o{ client_contacts : "client_id"
  clients ||--o{ client_addresses : "client_id"
  clients ||--o{ client_clinic_access : "client_id"
  clients ||--o{ consents : "client_id"
  animals |o--o{ consents : "animal_id"
  species ||--o{ animals : "species_id"
  breeds |o--o{ animals : "breed_id"
  animals ||--o{ animal_owners : "animal_id"
  clients ||--o{ animal_owners : "client_id"
  animals ||--o{ animal_identifiers : "animal_id"
  animals ||--o{ animal_allergies : "animal_id"
  animals ||--o{ animal_weights : "animal_id"
  animals ||--o{ animal_clinic_access : "animal_id"
  animals ||--o{ user_animal_access : "animal_id"
  species ||--o{ breeds : "species_id"
  animals ||--o{ animal_care_schedules : "animal_id"
  animal_care_schedules ||--o{ animal_care_schedule_events : "schedule_id"
```

## 4. Randevu, hizmet ve çalışma saatleri (appointment, catalog, staff)

4 tablo.

```mermaid
erDiagram
  appointments {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid client_id FK "clients"
    uuid animal_id FK "animals"
    uuid veterinarian_id FK "veterinarians"
    varchar appointment_no
    varchar appointment_type
    varchar status
    timestamptz starts_at
    uuid created_by FK "app_users"
    uuid service_id FK
    more ek_kolon "8 kolon daha"
  }
  appointment_status_history {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid appointment_id FK
    varchar old_status
    varchar new_status
    timestamptz changed_at
    uuid changed_by FK "app_users"
    text note
  }
  service_catalog {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar code
    varchar name
    varchar category
    numeric default_price
    numeric tax_rate
    int4 duration_minutes
    bool is_active
  }
  veterinarian_working_hours {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid veterinarian_id FK "veterinarians"
    int2 day_of_week
    time starts_at
    time ends_at
    date effective_from
    date effective_to
    bool is_active
    more ek_kolon "1 kolon daha"
  }
  service_catalog |o--o{ appointments : "service_id"
  appointments ||--o{ appointment_status_history : "appointment_id"
```

## 5. Muayene, reçete ve ek dosyalar (encounter, prescription)

12 tablo.

```mermaid
erDiagram
  encounters {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid animal_id FK "animals"
    uuid appointment_id FK "appointments"
    uuid attending_vet_id FK "veterinarians"
    varchar encounter_no
    varchar encounter_type
    varchar status
    timestamptz started_at
    timestamptz ended_at
    uuid created_by FK "app_users"
    more ek_kolon "10 kolon daha"
  }
  encounter_complaints {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    varchar complaint_code
    text description
    timestamptz onset_at
    varchar duration_text
    varchar severity
    text chronology
    bool is_resolved
    more ek_kolon "1 kolon daha"
  }
  encounter_findings {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    varchar body_system
    varchar anatomical_site
    varchar finding_type
    text description
    varchar severity
    bool is_abnormal
    more ek_kolon "1 kolon daha"
  }
  encounter_vitals {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    varchar metric_code
    numeric numeric_value
    text text_value
    varchar unit
    timestamptz measured_at
    uuid recorded_by FK "app_users"
    text notes
  }
  encounter_diagnoses {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    uuid diagnosis_id FK
    varchar diagnosis_type
    varchar certainty
    text notes
    timestamptz diagnosed_at
  }
  diagnosis_catalog {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar code
    varchar name
    text description
    uuid species_id FK "species"
    bool is_active
  }
  encounter_treatments {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    varchar item_type
    varchar name
    uuid product_id FK "products"
    numeric dose
    varchar dose_unit
    varchar route
    varchar frequency_text
    int4 duration_days
    uuid created_by FK "app_users"
    more ek_kolon "4 kolon daha"
  }
  encounter_addenda {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    uuid clinic_id FK "clinics"
    text note
    uuid created_by FK "app_users"
    more ek_kolon "1 kolon daha"
  }
  clinical_documents {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid client_id FK "clients"
    uuid animal_id FK "animals"
    uuid encounter_id FK
    varchar document_type
    varchar title
    varchar storage_provider
    text object_key
    varchar original_filename
    uuid uploaded_by FK "app_users"
    more ek_kolon "4 kolon daha"
  }
  prescriptions {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid encounter_id FK
    uuid animal_id FK "animals"
    uuid prescribed_by FK "veterinarians"
    varchar prescription_no
    varchar status
    timestamptz prescribed_at
    date valid_until
    text general_instructions
    more ek_kolon "1 kolon daha"
  }
  prescription_items {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid prescription_id FK
    uuid product_id FK "products"
    int4 line_no
    numeric dose
    varchar dose_unit
    varchar route
    varchar frequency_text
    int4 duration_days
    numeric quantity_prescribed
    int4 refills_allowed
    more ek_kolon "2 kolon daha"
  }
  medication_administrations {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK "animals"
    uuid encounter_id FK
    uuid product_id FK "products"
    uuid lot_id FK "inventory_lots"
    uuid prescription_item_id FK
    uuid care_schedule_event_id FK "animal_care_schedule_events"
    timestamptz administered_at
    numeric dose
    uuid administered_by FK "veterinarians"
    uuid inventory_transaction_id FK "inventory_transactions"
    more ek_kolon "4 kolon daha"
  }
  encounters ||--o{ encounter_complaints : "encounter_id"
  encounters ||--o{ encounter_findings : "encounter_id"
  encounters ||--o{ encounter_vitals : "encounter_id"
  encounters ||--o{ encounter_diagnoses : "encounter_id"
  diagnosis_catalog ||--o{ encounter_diagnoses : "diagnosis_id"
  encounters ||--o{ encounter_treatments : "encounter_id"
  encounters ||--o{ encounter_addenda : "encounter_id"
  encounters |o--o{ clinical_documents : "encounter_id"
  encounters ||--o{ prescriptions : "encounter_id"
  prescriptions ||--o{ prescription_items : "prescription_id"
  prescription_items |o--o{ medication_administrations : "prescription_item_id"
  encounters |o--o{ medication_administrations : "encounter_id"
```

## 6. Aşı protokolü ve aşı kaydı (vaccine)

5 tablo.

```mermaid
erDiagram
  vaccine_protocols {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar code
    varchar name
    uuid species_id FK "species"
    int4 version_no
    varchar status
    uuid approved_by FK "veterinarians"
    timestamptz approved_at
    text notes
    int4 booster_interval_days
    more ek_kolon "2 kolon daha"
  }
  vaccine_protocol_doses {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid protocol_id FK
    int4 dose_number
    uuid vaccine_product_id FK "products"
    int4 recommended_age_days
    int4 interval_from_previous_days
    text notes
    varchar vaccine_name
    more ek_kolon "1 kolon daha"
  }
  vaccine_records {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid animal_id FK "animals"
    uuid encounter_id FK "encounters"
    uuid vaccine_product_id FK "products"
    uuid lot_id FK "inventory_lots"
    uuid care_schedule_event_id FK "animal_care_schedule_events"
    uuid administered_by FK "veterinarians"
    uuid inventory_transaction_id FK "inventory_transactions"
    uuid clinic_id FK "clinics"
    uuid created_by FK "app_users"
    uuid protocol_dose_id FK
    more ek_kolon "13 kolon daha"
  }
  vaccine_details {
    uuid organization_id PK, FK "organizations"
    uuid product_id PK, FK "products"
    text target_diseases
    uuid target_species_id FK "species"
    int4 minimum_age_days
    int4 booster_interval_days
    text storage_temperature
  }
  vaccine_reminder_dispatches {
    uuid organization_id PK, FK "organizations"
    uuid vaccine_record_id PK, FK
    varchar reminder_kind PK
    date due_date
    more ek_kolon "1 kolon daha"
  }
  vaccine_protocols ||--o{ vaccine_protocol_doses : "protocol_id"
  vaccine_protocol_doses |o--o{ vaccine_records : "protocol_dose_id"
  vaccine_records ||--o{ vaccine_reminder_dispatches : "vaccine_record_id"
```

## 7. Ürün ve stok (product, inventory)

9 tablo.

```mermaid
erDiagram
  products {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar sku
    varchar barcode
    varchar name
    varchar product_type
    varchar brand
    varchar base_unit
    bool is_stock_item
    bool tracks_lot
    bool tracks_expiry
    numeric minimum_stock
    more ek_kolon "6 kolon daha"
  }
  medication_details {
    uuid organization_id PK, FK "organizations"
    uuid product_id PK, FK
    varchar active_ingredient
    varchar strength
    varchar dosage_form
    varchar default_route
    text storage_instructions
    int4 withdrawal_period_days
    text species_warnings
  }
  inventory_locations {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    varchar code
    varchar name
    varchar location_type
    bool is_active
    more ek_kolon "1 kolon daha"
  }
  inventory_lots {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid product_id FK
    varchar lot_number
    date manufactured_at
    date expires_at
    timestamptz received_at
    uuid supplier_id FK
    numeric unit_cost
    text notes
    more ek_kolon "1 kolon daha"
  }
  inventory_transactions {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid location_id FK
    varchar transaction_no
    varchar transaction_type
    varchar status
    timestamptz occurred_at
    varchar reference_type
    uuid reference_id
    text notes
    uuid created_by FK "app_users"
    uuid posted_by FK "app_users"
    more ek_kolon "2 kolon daha"
  }
  inventory_transaction_lines {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid transaction_id FK
    uuid product_id FK
    uuid lot_id FK
    bpchar direction
    numeric quantity
    numeric unit_cost
    text line_note
    more ek_kolon "1 kolon daha"
  }
  suppliers {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar supplier_code
    varchar name
    varchar tax_number
    varchar contact_name
    varchar phone
    varchar email
    text address_text
    varchar payment_terms
    bool is_active
    more ek_kolon "1 kolon daha"
  }
  purchase_orders {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid supplier_id FK
    varchar po_number
    varchar status
    date ordered_at
    date expected_at
    bpchar currency
    text notes
    uuid created_by FK "app_users"
    more ek_kolon "2 kolon daha"
  }
  purchase_order_lines {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid purchase_order_id FK
    uuid product_id FK
    numeric quantity_ordered
    numeric quantity_received
    numeric unit_cost
    numeric tax_rate
    text notes
  }
  products ||--o{ medication_details : "product_id"
  products ||--o{ inventory_lots : "product_id"
  suppliers |o--o{ inventory_lots : "supplier_id"
  inventory_locations ||--o{ inventory_transactions : "location_id"
  inventory_transactions ||--o{ inventory_transaction_lines : "transaction_id"
  products ||--o{ inventory_transaction_lines : "product_id"
  inventory_lots |o--o{ inventory_transaction_lines : "lot_id"
  suppliers ||--o{ purchase_orders : "supplier_id"
  purchase_orders ||--o{ purchase_order_lines : "purchase_order_id"
  products ||--o{ purchase_order_lines : "product_id"
```

## 8. Fatura, ödeme ve komisyon (billing, commission)

9 tablo.

```mermaid
erDiagram
  invoices {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid inventory_location_id FK "inventory_locations"
    uuid client_id FK "clients"
    uuid animal_id FK "animals"
    uuid encounter_id FK "encounters"
    varchar invoice_no
    varchar invoice_type
    varchar status
    bpchar currency
    uuid created_by FK "app_users"
    more ek_kolon "6 kolon daha"
  }
  invoice_lines {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid invoice_id FK
    int4 line_no
    varchar line_type
    uuid service_id FK "service_catalog"
    uuid product_id FK "products"
    varchar description
    numeric quantity
    numeric unit_price
    numeric discount_rate
    uuid lot_id FK "inventory_lots"
    more ek_kolon "5 kolon daha"
  }
  invoice_payments {
    uuid organization_id PK, FK "organizations"
    uuid invoice_id PK, FK
    uuid payment_id PK, FK
    numeric applied_amount
    timestamptz applied_at
  }
  payments {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK "clients"
    uuid clinic_id FK "clinics"
    varchar payment_no
    varchar payment_method
    varchar status
    numeric amount
    bpchar currency
    timestamptz paid_at
    varchar reference_no
    uuid received_by FK "app_users"
    more ek_kolon "2 kolon daha"
  }
  commission_rules {
    uuid id PK
    varchar code UK
    varchar name
    varchar product_type
    numeric rate_percent
    timestamptz valid_from
    timestamptz valid_to
    bool is_active
    uuid created_by_admin_id FK "platform_admins"
    more ek_kolon "2 kolon daha"
  }
  commission_records {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid invoice_id FK
    uuid invoice_line_id FK
    uuid commission_rule_id FK
    numeric eligible_amount
    numeric rate_percent
    numeric commission_amount
    varchar status
    timestamptz calculated_at
    timestamptz settled_at
    more ek_kolon "2 kolon daha"
  }
  expenses {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid category_id FK
    varchar expense_no
    varchar description
    numeric amount
    bpchar currency
    date expense_date
    varchar payment_status
    varchar payment_method
    uuid created_by FK "app_users"
    more ek_kolon "5 kolon daha"
  }
  expense_categories {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar name
    bool is_active
    more ek_kolon "1 kolon daha"
  }
  sequence_counters {
    uuid organization_id PK, FK "organizations"
    varchar counter_key PK
    int8 last_value
    more ek_kolon "1 kolon daha"
  }
  invoices ||--o{ invoice_lines : "invoice_id"
  invoices ||--o{ invoice_payments : "invoice_id"
  payments ||--o{ invoice_payments : "payment_id"
  commission_rules ||--o{ commission_records : "commission_rule_id"
  invoices ||--o{ commission_records : "invoice_id"
  invoice_lines ||--o{ commission_records : "invoice_line_id"
  expense_categories ||--o{ expenses : "category_id"
```

## 9. Bildirim, denetim izi ve hayvan sahibi hesabı (notification, audit, portal)

7 tablo.

```mermaid
erDiagram
  notification_outbox {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK "clients"
    uuid animal_id FK "animals"
    uuid appointment_id FK "appointments"
    uuid care_event_id FK "animal_care_schedule_events"
    varchar channel
    varchar recipient
    varchar subject
    text message_body
    timestamptz scheduled_at
    uuid user_id FK "app_users"
    more ek_kolon "9 kolon daha"
  }
  notification_preferences {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid client_id FK "clients"
    varchar notification_type
    varchar channel
    bool is_enabled
    uuid user_id FK "app_users"
    more ek_kolon "1 kolon daha"
  }
  push_devices {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid user_id FK "app_users"
    varchar expo_push_token
    varchar platform
    timestamptz last_seen_at
    more ek_kolon "1 kolon daha"
  }
  audit_logs {
    int8 id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid actor_user_id FK "app_users"
    varchar action
    varchar entity_type
    uuid entity_id
    timestamptz occurred_at
    varchar request_id
    inet ip_address
    text user_agent
    jsonb old_values
    more ek_kolon "2 kolon daha"
  }
  owner_accounts {
    uuid id PK
    varchar email
    varchar phone
    varchar phone_normalized
    text password_hash
    varchar full_name
    bool is_active
    more ek_kolon "2 kolon daha"
  }
  owner_account_links {
    uuid owner_account_id PK, FK
    uuid organization_id PK, FK "organizations"
    uuid app_user_id FK "app_users"
    timestamptz linked_at
  }
  owner_refresh_tokens {
    uuid id PK
    uuid owner_account_id FK
    varchar token_hash UK
    uuid token_family_id
    timestamptz expires_at
    timestamptz revoked_at
    varchar replaced_by_token_hash
    timestamptz last_used_at
    more ek_kolon "1 kolon daha"
  }
  owner_accounts ||--o{ owner_account_links : "owner_account_id"
  owner_accounts ||--o{ owner_refresh_tokens : "owner_account_id"
```

## 10. Laboratuvar ve görüntüleme (lab, imaging; şemada hazır, ilk sürümde API yok)

11 tablo.

```mermaid
erDiagram
  lab_test_definitions {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar code
    varchar name
    varchar category
    varchar specimen_type
    varchar method
    varchar result_type
    varchar default_unit
    numeric turnaround_hours
    bool requires_fasting
    text instructions
    more ek_kolon "2 kolon daha"
  }
  lab_reference_ranges {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid test_definition_id FK
    uuid species_id FK "species"
    varchar sex
    int4 age_days_min
    int4 age_days_max
    numeric reference_min
    numeric reference_max
    numeric critical_min
    numeric critical_max
    varchar unit
    more ek_kolon "1 kolon daha"
  }
  lab_orders {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid animal_id FK "animals"
    uuid encounter_id FK "encounters"
    uuid ordered_by_vet_id FK "veterinarians"
    varchar order_no
    varchar status
    varchar priority
    timestamptz ordered_at
    bool fasting_confirmed
    text clinical_notes
    more ek_kolon "2 kolon daha"
  }
  lab_order_items {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid lab_order_id FK
    uuid test_definition_id FK
    int4 line_no
    varchar status
    text lab_notes
    more ek_kolon "1 kolon daha"
  }
  lab_samples {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid lab_order_item_id FK
    varchar accession_no
    varchar sample_type
    varchar container_type
    timestamptz collected_at
    uuid collected_by FK "app_users"
    timestamptz received_at
    varchar sample_status
    text rejection_reason
    text notes
    more ek_kolon "1 kolon daha"
  }
  lab_results {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid lab_order_item_id FK
    numeric result_numeric
    text result_text
    bool result_boolean
    jsonb result_json
    varchar unit
    numeric reference_min
    numeric reference_max
    numeric critical_min
    uuid validated_by FK "app_users"
    more ek_kolon "8 kolon daha"
  }
  imaging_procedure_definitions {
    uuid id PK
    uuid organization_id FK "organizations"
    varchar code
    varchar name
    varchar modality
    varchar body_region
    text preparation
    numeric default_price
    bool is_active
  }
  imaging_orders {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid clinic_id FK "clinics"
    uuid animal_id FK "animals"
    uuid encounter_id FK "encounters"
    uuid ordered_by_vet_id FK "veterinarians"
    varchar order_no
    varchar status
    varchar priority
    text clinical_indication
    timestamptz ordered_at
    more ek_kolon "2 kolon daha"
  }
  imaging_studies {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid imaging_order_id FK
    uuid procedure_definition_id FK
    varchar study_no
    varchar body_site
    varchar laterality
    int4 view_count
    timestamptz performed_at
    uuid performed_by FK "veterinarians"
    varchar status
    text technical_notes
    more ek_kolon "1 kolon daha"
  }
  imaging_files {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid imaging_study_id FK
    varchar file_role
    varchar storage_provider
    text object_key
    varchar original_filename
    varchar mime_type
    int8 size_bytes
    bpchar sha256_checksum
    uuid uploaded_by FK "app_users"
    timestamptz uploaded_at
  }
  imaging_reports {
    uuid id PK
    uuid organization_id FK "organizations"
    uuid imaging_study_id FK
    text findings
    text impression
    text recommendations
    uuid reported_by FK "veterinarians"
    timestamptz reported_at
    timestamptz signed_at
    int4 report_version
    bool is_current
  }
  lab_test_definitions ||--o{ lab_reference_ranges : "test_definition_id"
  lab_orders ||--o{ lab_order_items : "lab_order_id"
  lab_test_definitions ||--o{ lab_order_items : "test_definition_id"
  lab_order_items ||--o{ lab_samples : "lab_order_item_id"
  lab_order_items ||--o{ lab_results : "lab_order_item_id"
  imaging_orders ||--o{ imaging_studies : "imaging_order_id"
  imaging_procedure_definitions ||--o{ imaging_studies : "procedure_definition_id"
  imaging_studies ||--o{ imaging_files : "imaging_study_id"
  imaging_studies ||--o{ imaging_reports : "imaging_study_id"
```
