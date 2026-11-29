package org.codeflow.veterineryproject.portal.repository;

import org.codeflow.veterineryproject.portal.model.OwnerAccount;
import org.codeflow.veterineryproject.portal.model.OwnerLink;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Global sahip hesabı (V30). Tablolar uygulama rolüne kapalıdır; tüm erişim SECURITY DEFINER fonksiyonlarladır
 * ve oturum öncesi (tenant bağlamı olmadan) çalışır.
 */
@Repository
public class OwnerAccountRepository {

    /** Giriş doğrulaması için parola özetiyle birlikte hesap. */
    public record Credentials(OwnerAccount account, String passwordHash) {
    }

    private final JdbcTemplate jdbc;

    public OwnerAccountRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public UUID register(String email, String phone, String passwordHash, String fullName) {
        return jdbc.queryForObject("select vet.portal_register_owner(?, ?, ?, ?)", UUID.class,
                email, phone, passwordHash, fullName);
    }

    public Optional<Credentials> findByEmail(String email) {
        return jdbc.query("select * from vet.portal_find_owner_by_email(?)", (rs, i) -> new Credentials(
                new OwnerAccount(rs.getObject("id", UUID.class), rs.getString("email"), rs.getString("phone"),
                        rs.getString("full_name"), rs.getBoolean("is_active")),
                rs.getString("password_hash")), email).stream().findFirst();
    }

    public Optional<OwnerAccount> findById(UUID ownerAccountId) {
        return jdbc.query("select * from vet.portal_find_owner(?)", (rs, i) -> new OwnerAccount(
                rs.getObject("id", UUID.class), rs.getString("email"), rs.getString("phone"),
                rs.getString("full_name"), rs.getBoolean("is_active")), ownerAccountId).stream().findFirst();
    }

    /** FG-B3: e-posta + telefonu eşleşen müşteri kartlarını bağlar; dönen bağlı organizasyon sayısıdır. */
    public int linkCards(UUID ownerAccountId) {
        Integer n = jdbc.queryForObject("select vet.portal_link_owner_cards(?)", Integer.class, ownerAccountId);
        return n == null ? 0 : n;
    }

    public List<OwnerLink> links(UUID ownerAccountId) {
        return jdbc.query("select * from vet.portal_owner_links(?)", (rs, i) -> new OwnerLink(
                rs.getObject("organization_id", UUID.class), rs.getString("organization_name"),
                rs.getObject("app_user_id", UUID.class)), ownerAccountId);
    }

    public void storeRefreshToken(UUID ownerAccountId, String tokenHash, UUID familyId, OffsetDateTime expiresAt) {
        jdbc.queryForList("select vet.portal_store_refresh_token(?, ?, ?, ?)", ownerAccountId, tokenHash, familyId, expiresAt);
    }

    /** Geçerli token döndürülür ve hesap kimliği gelir; geçersiz/yeniden kullanılmış token boş döner. */
    public Optional<UUID> rotateRefreshToken(String tokenHash, String newTokenHash, OffsetDateTime expiresAt) {
        return Optional.ofNullable(jdbc.queryForObject("select vet.portal_rotate_refresh_token(?, ?, ?)", UUID.class,
                tokenHash, newTokenHash, expiresAt));
    }

    public void revokeRefreshToken(UUID ownerAccountId, String tokenHash) {
        jdbc.queryForList("select vet.portal_revoke_refresh_token(?, ?)", ownerAccountId, tokenHash);
    }
}
