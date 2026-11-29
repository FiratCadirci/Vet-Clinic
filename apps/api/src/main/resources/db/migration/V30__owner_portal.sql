-- Hayvan sahibi mobil portalı (FG-B3, FG-H1..H4, FG-E4, FOG-13).
-- Sahip hesabı organizasyondan bağımsızdır (tek hesap, birden çok klinik). Her organizasyonda sahibin bir
-- app_user'ı vardır ve clients.app_user_id ile müşteri kartına bağlanır; böylece V1'deki sahip RLS politikaları
-- (owner_select_appointments, owner_insert_appointment_request, owner_cancel_appointment_request ...) ve
-- vet.grant_owner_user_animal_access trigger'ı olduğu gibi çalışır.

-- ---------------------------------------------------------------------------
-- 1. Randevuda hizmet: personel isteğinde opsiyonel, portal talebinde zorunlu (uygulamada doğrulanır).
-- ---------------------------------------------------------------------------
ALTER TABLE vet.appointments
    ADD COLUMN service_id uuid,
    ADD CONSTRAINT fk_appointments_service
        FOREIGN KEY (organization_id, service_id) REFERENCES vet.service_catalog (organization_id, id);

-- ---------------------------------------------------------------------------
-- 2. Global sahip hesabı ve yenileme token'ları. Organizasyon kapsamı yoktur; uygulama rolü tablolara doğrudan
--    erişemez (politika her şeyi reddeder), erişim yalnızca aşağıdaki SECURITY DEFINER fonksiyonlarladır.
-- ---------------------------------------------------------------------------
CREATE TABLE vet.owner_accounts (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email               varchar(254) NOT NULL,
    phone               varchar(40) NOT NULL,
    phone_normalized    varchar(20) NOT NULL,
    password_hash       text NOT NULL,
    full_name           varchar(200) NOT NULL,
    is_active           boolean NOT NULL DEFAULT true,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_owner_accounts_email_lower ON vet.owner_accounts (lower(email));

CREATE TABLE vet.owner_refresh_tokens (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_account_id        uuid NOT NULL REFERENCES vet.owner_accounts(id) ON DELETE CASCADE,
    token_hash              varchar(128) NOT NULL,
    token_family_id         uuid NOT NULL,
    expires_at              timestamptz NOT NULL,
    revoked_at              timestamptz,
    replaced_by_token_hash  varchar(128),
    created_at              timestamptz NOT NULL DEFAULT now(),
    last_used_at            timestamptz,
    CONSTRAINT uq_owner_refresh_tokens_hash UNIQUE (token_hash)
);
CREATE INDEX ix_owner_refresh_tokens_family ON vet.owner_refresh_tokens (token_family_id);

ALTER TABLE vet.owner_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet.owner_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY definer_functions_only ON vet.owner_accounts USING (false) WITH CHECK (false);

ALTER TABLE vet.owner_refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet.owner_refresh_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY definer_functions_only ON vet.owner_refresh_tokens USING (false) WITH CHECK (false);

-- Sahip hesabının bir organizasyondaki kimliği (app_user). Organizasyon kapsamlıdır; oturum öncesi okuma
-- SECURITY DEFINER fonksiyonla yapılır.
CREATE TABLE vet.owner_account_links (
    owner_account_id    uuid NOT NULL REFERENCES vet.owner_accounts(id) ON DELETE CASCADE,
    organization_id     uuid NOT NULL REFERENCES vet.organizations(id),
    app_user_id         uuid NOT NULL,
    linked_at           timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_account_id, organization_id),
    CONSTRAINT uq_owner_account_links_user UNIQUE (organization_id, app_user_id),
    FOREIGN KEY (organization_id, app_user_id) REFERENCES vet.app_users (organization_id, id) ON DELETE CASCADE
);

ALTER TABLE vet.owner_account_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet.owner_account_links FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vet.owner_account_links
    USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

-- Telefon karşılaştırması: yalnız rakamlar, son 10 hane (0555..., +90 555..., 555... aynı numaradır).
CREATE OR REPLACE FUNCTION vet.normalize_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
$$;

-- ---------------------------------------------------------------------------
-- 3. Hesap fonksiyonları (oturum öncesi; SECURITY DEFINER).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION vet.portal_register_owner(p_email text, p_phone text, p_password_hash text, p_full_name text)
RETURNS uuid
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    INSERT INTO vet.owner_accounts (email, phone, phone_normalized, password_hash, full_name)
    VALUES (lower(btrim(p_email)), btrim(p_phone), vet.normalize_phone(p_phone), p_password_hash, btrim(p_full_name))
    RETURNING id;
$$;

-- Giriş için parola özetiyle birlikte; yalnız uygulama kimlik doğrulamasında kullanılır.
CREATE OR REPLACE FUNCTION vet.portal_find_owner_by_email(p_email text)
RETURNS TABLE (id uuid, email text, phone text, full_name text, password_hash text, is_active boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    SELECT a.id, a.email::text, a.phone::text, a.full_name::text, a.password_hash, a.is_active
      FROM vet.owner_accounts a
     WHERE lower(a.email) = lower(btrim(p_email));
$$;

CREATE OR REPLACE FUNCTION vet.portal_find_owner(p_owner_account_id uuid)
RETURNS TABLE (id uuid, email text, phone text, full_name text, is_active boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    SELECT a.id, a.email::text, a.phone::text, a.full_name::text, a.is_active
      FROM vet.owner_accounts a
     WHERE a.id = p_owner_account_id;
$$;

-- FG-B3: aynı e-posta + normalize telefona sahip, mobil hesaba bağlanmamış tüm müşteri kartlarını hesaba bağlar.
-- Her organizasyonda tek app_user (rolsüz, şubesiz, parolasız: personel girişi yapamaz) kullanılır; kartın
-- güncel sahiplik ilişkileri için mobil erişim (user_animal_access) açılır. Başka hesaba bağlı kart atlanır.
-- Tekrar çalıştırılabilir; her girişte yeni açılan kartlar da bağlanır. Dönen: bağlı organizasyon sayısı.
CREATE OR REPLACE FUNCTION vet.portal_link_owner_cards(p_owner_account_id uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
DECLARE
    acc vet.owner_accounts%ROWTYPE;
    card record;
    v_user uuid;
BEGIN
    SELECT * INTO acc FROM vet.owner_accounts WHERE id = p_owner_account_id AND is_active;
    IF NOT FOUND THEN
        RETURN 0;
    END IF;

    FOR card IN
        SELECT c.organization_id, c.id AS client_id, c.app_user_id
          FROM vet.clients c
          JOIN vet.organizations o ON o.id = c.organization_id AND o.is_active
         WHERE c.is_active
           AND EXISTS (SELECT 1 FROM vet.client_contacts e
                        WHERE e.organization_id = c.organization_id AND e.client_id = c.id
                          AND e.contact_type = 'EMAIL' AND lower(btrim(e.contact_value)) = lower(acc.email))
           AND EXISTS (SELECT 1 FROM vet.client_contacts p
                        WHERE p.organization_id = c.organization_id AND p.client_id = c.id
                          AND p.contact_type IN ('PHONE', 'WHATSAPP')
                          AND vet.normalize_phone(p.contact_value) = acc.phone_normalized)
         ORDER BY c.organization_id, c.created_at, c.id
    LOOP
        v_user := NULL;
        SELECT l.app_user_id INTO v_user
          FROM vet.owner_account_links l
         WHERE l.owner_account_id = acc.id AND l.organization_id = card.organization_id;

        IF v_user IS NULL THEN
            IF card.app_user_id IS NOT NULL THEN
                -- Kartın mobil kullanıcısı zaten varsa yalnız aynı e-postaya aitse benimsenir.
                SELECT u.id INTO v_user FROM vet.app_users u
                 WHERE u.organization_id = card.organization_id AND u.id = card.app_user_id
                   AND lower(u.email) = acc.email;
            ELSE
                SELECT u.id INTO v_user FROM vet.app_users u
                 WHERE u.organization_id = card.organization_id AND lower(u.email) = acc.email;
                IF v_user IS NULL THEN
                    INSERT INTO vet.app_users (organization_id, email, password_hash, display_name, phone, is_active)
                    VALUES (card.organization_id, acc.email, '!owner-portal', acc.full_name, acc.phone, true)
                    RETURNING id INTO v_user;
                END IF;
            END IF;
            IF v_user IS NULL OR EXISTS (SELECT 1 FROM vet.owner_account_links l
                                          WHERE l.organization_id = card.organization_id AND l.app_user_id = v_user) THEN
                CONTINUE;
            END IF;
            INSERT INTO vet.owner_account_links (owner_account_id, organization_id, app_user_id)
            VALUES (acc.id, card.organization_id, v_user);
        END IF;

        IF card.app_user_id IS NULL THEN
            -- Bir kullanıcı organizasyonda tek karta bağlanabilir (uq_clients_org_app_user).
            IF EXISTS (SELECT 1 FROM vet.clients c2
                        WHERE c2.organization_id = card.organization_id AND c2.app_user_id = v_user) THEN
                CONTINUE;
            END IF;
            UPDATE vet.clients SET app_user_id = v_user, updated_at = now()
             WHERE organization_id = card.organization_id AND id = card.client_id;
        ELSIF card.app_user_id <> v_user THEN
            CONTINUE;
        END IF;

        INSERT INTO vet.user_animal_access (organization_id, animal_id, user_id, access_source)
        SELECT ao.organization_id, ao.animal_id, v_user, 'OWNER_RELATIONSHIP'
          FROM vet.animal_owners ao
         WHERE ao.organization_id = card.organization_id
           AND ao.client_id = card.client_id
           AND ao.valid_to IS NULL
           AND ao.relationship_type IN ('OWNER', 'CO_OWNER', 'GUARDIAN')
        ON CONFLICT (organization_id, animal_id, user_id) WHERE revoked_at IS NULL DO NOTHING;
    END LOOP;

    RETURN (SELECT count(*) FROM vet.owner_account_links WHERE owner_account_id = acc.id);
END;
$$;

-- Hesabın bağlı olduğu aktif organizasyonlar ve oradaki app_user kimliği (portal isteğinin tenant bağlamı).
CREATE OR REPLACE FUNCTION vet.portal_owner_links(p_owner_account_id uuid)
RETURNS TABLE (organization_id uuid, organization_name text, app_user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    SELECT l.organization_id, o.name::text, l.app_user_id
      FROM vet.owner_account_links l
      JOIN vet.owner_accounts a ON a.id = l.owner_account_id AND a.is_active
      JOIN vet.organizations o ON o.id = l.organization_id AND o.is_active
      JOIN vet.app_users u ON u.organization_id = l.organization_id AND u.id = l.app_user_id AND u.is_active
     WHERE l.owner_account_id = p_owner_account_id
     ORDER BY o.name, o.id;
$$;

CREATE OR REPLACE FUNCTION vet.portal_store_refresh_token(p_owner_account_id uuid, p_token_hash text, p_family_id uuid,
                                                          p_expires_at timestamptz)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    INSERT INTO vet.owner_refresh_tokens (owner_account_id, token_hash, token_family_id, expires_at)
    VALUES (p_owner_account_id, p_token_hash, p_family_id, p_expires_at);
$$;

-- Yenileme token'ı döndürme: geçerliyse eskisi iptal edilip yenisi aynı aileye yazılır ve hesap kimliği döner.
-- İptal edilmiş token yeniden kullanılırsa (çalınma belirtisi) tüm aile iptal edilir; geçersizse NULL döner.
CREATE OR REPLACE FUNCTION vet.portal_rotate_refresh_token(p_token_hash text, p_new_token_hash text, p_expires_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
DECLARE
    t vet.owner_refresh_tokens%ROWTYPE;
BEGIN
    SELECT * INTO t FROM vet.owner_refresh_tokens WHERE token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    IF t.revoked_at IS NOT NULL THEN
        UPDATE vet.owner_refresh_tokens SET revoked_at = now()
         WHERE token_family_id = t.token_family_id AND revoked_at IS NULL;
        RETURN NULL;
    END IF;
    IF t.expires_at < now()
       OR NOT EXISTS (SELECT 1 FROM vet.owner_accounts a WHERE a.id = t.owner_account_id AND a.is_active) THEN
        RETURN NULL;
    END IF;
    UPDATE vet.owner_refresh_tokens
       SET revoked_at = now(), last_used_at = now(), replaced_by_token_hash = p_new_token_hash
     WHERE id = t.id;
    INSERT INTO vet.owner_refresh_tokens (owner_account_id, token_hash, token_family_id, expires_at)
    VALUES (t.owner_account_id, p_new_token_hash, t.token_family_id, p_expires_at);
    RETURN t.owner_account_id;
END;
$$;

-- Çıkış: token'ın ailesi iptal edilir (yalnız token sahibinin kendisi).
CREATE OR REPLACE FUNCTION vet.portal_revoke_refresh_token(p_owner_account_id uuid, p_token_hash text)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    UPDATE vet.owner_refresh_tokens SET revoked_at = now()
     WHERE revoked_at IS NULL
       AND token_family_id IN (SELECT token_family_id FROM vet.owner_refresh_tokens
                                WHERE token_hash = p_token_hash AND owner_account_id = p_owner_account_id);
$$;

-- ---------------------------------------------------------------------------
-- 4. Sahip RLS politikalarının tamamlanması. V8'den beri şube erişim tabloları klinik grubu rolüne bağlı olduğu
--    için V1'deki owner_insert_appointment_request alt sorguları sahibe hiç satır göstermiyordu; uygun saat
--    hesabı da şube ve çalışma saatlerini okuyamıyordu. Aşağıdaki SELECT politikaları yalnız oturumdaki sahibin
--    kendi kartı / hayvanı ve o kartın erişimi olan klinik grubuyla sınırlıdır. Yardımcı fonksiyonlar
--    SECURITY DEFINER'dır: politikalar arası özyinelemeyi (clients <-> client_clinic_access) önler.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION vet.current_user_owns_client(p_organization_id uuid, p_client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM vet.clients c
         WHERE c.organization_id = p_organization_id
           AND c.id = p_client_id
           AND c.app_user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    );
$$;

CREATE OR REPLACE FUNCTION vet.current_user_has_animal_access(p_organization_id uuid, p_animal_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM vet.user_animal_access ua
         WHERE ua.organization_id = p_organization_id
           AND ua.animal_id = p_animal_id
           AND ua.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
           AND ua.revoked_at IS NULL
    );
$$;

-- Şube, oturumdaki sahibin müşteri kartının erişimi olan bir şubeyle aynı klinik grubunda mı?
CREATE OR REPLACE FUNCTION vet.current_owner_has_clinic_group_access(p_organization_id uuid, p_clinic_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = vet, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM vet.clinics target
          JOIN vet.clinics own
            ON own.organization_id = target.organization_id AND own.clinic_group_id = target.clinic_group_id
          JOIN vet.client_clinic_access ca
            ON ca.organization_id = own.organization_id AND ca.clinic_id = own.id AND ca.revoked_at IS NULL
          JOIN vet.clients c
            ON c.organization_id = ca.organization_id AND c.id = ca.client_id AND c.is_active
         WHERE target.organization_id = p_organization_id
           AND target.id = p_clinic_id
           AND c.app_user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    );
$$;

CREATE POLICY owner_select_client_clinic_access ON vet.client_clinic_access
FOR SELECT USING (
    organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    AND revoked_at IS NULL
    AND vet.current_user_owns_client(organization_id, client_id)
);

CREATE POLICY owner_select_animal_clinic_access ON vet.animal_clinic_access
FOR SELECT USING (
    organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    AND revoked_at IS NULL
    AND vet.current_user_has_animal_access(organization_id, animal_id)
);

-- Klinik iletişim bilgileri ve randevu şubeleri (FG-H2, FG-H3).
CREATE POLICY owner_select_clinics ON vet.clinics
FOR SELECT USING (
    organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    AND vet.current_owner_has_clinic_group_access(organization_id, id)
);

-- Uygun saat hesabı ve randevu çalışma saati trigger'ı için (yalnız saat aralıkları).
CREATE POLICY owner_select_working_hours ON vet.veterinarian_working_hours
FOR SELECT USING (
    organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    AND vet.current_owner_has_clinic_group_access(organization_id, clinic_id)
);

-- İptal geçişinden sonra aynı işlemde iptal zamanı/gerekçesi yazılabilsin (owner_cancel_appointment_request
-- yalnız iptal edilebilir durumdaki satırı günceller).
CREATE POLICY owner_update_cancelled_appointment ON vet.appointments
FOR UPDATE USING (
    organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    AND status = 'CANCELLED'
    AND vet.current_user_owns_client(organization_id, client_id)
    AND vet.current_user_has_animal_access(organization_id, animal_id)
)
WITH CHECK (
    organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    AND status = 'CANCELLED'
    AND vet.current_user_owns_client(organization_id, client_id)
    AND vet.current_user_has_animal_access(organization_id, animal_id)
);

REVOKE ALL ON FUNCTION vet.portal_register_owner(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_find_owner_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_find_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_link_owner_cards(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_owner_links(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_store_refresh_token(uuid, text, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_rotate_refresh_token(text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.portal_revoke_refresh_token(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.current_user_owns_client(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.current_user_has_animal_access(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vet.current_owner_has_clinic_group_access(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION vet.portal_register_owner(text, text, text, text) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_find_owner_by_email(text) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_find_owner(uuid) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_link_owner_cards(uuid) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_owner_links(uuid) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_store_refresh_token(uuid, text, uuid, timestamptz) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_rotate_refresh_token(text, text, timestamptz) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.portal_revoke_refresh_token(uuid, text) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.current_user_owns_client(uuid, uuid) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.current_user_has_animal_access(uuid, uuid) TO vet_app;
GRANT EXECUTE ON FUNCTION vet.current_owner_has_clinic_group_access(uuid, uuid) TO vet_app;
