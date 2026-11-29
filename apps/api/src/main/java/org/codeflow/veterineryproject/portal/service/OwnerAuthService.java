package org.codeflow.veterineryproject.portal.service;

import org.codeflow.veterineryproject.auth.security.OwnerPrincipal;
import org.codeflow.veterineryproject.auth.service.JwtTokenService;
import org.codeflow.veterineryproject.common.api.ConflictException;
import org.codeflow.veterineryproject.portal.dto.OwnerAuthResponse;
import org.codeflow.veterineryproject.portal.dto.OwnerProfileResponse;
import org.codeflow.veterineryproject.portal.dto.RegisterOwnerRequest;
import org.codeflow.veterineryproject.portal.model.OwnerAccount;
import org.codeflow.veterineryproject.portal.repository.OwnerAccountRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Hayvan sahibi hesabı (FG-B3, FG-H4): kayıt, giriş, token yenileme, çıkış. Kayıtta ve her girişte e-posta + telefonu
 * eşleşen müşteri kartları hesaba bağlanır (kural DB'de: vet.portal_link_owner_cards). Personel hesabından ayrıdır:
 * token türü OWNER_ACCESS, yenileme token'ları ayrı tabloda.
 */
@Service
public class OwnerAuthService {

    private static final String INVALID_CREDENTIALS = "Kimlik bilgileri hatalı.";
    private static final String INVALID_TOKEN = "Kimlik doğrulama başarısız.";

    private final OwnerAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenService jwt;
    private final TransactionTemplate tx;
    private final long refreshTokenTtlSeconds;

    public OwnerAuthService(OwnerAccountRepository accounts, PasswordEncoder passwordEncoder, JwtTokenService jwt,
                            PlatformTransactionManager transactionManager,
                            @Value("${app.security.jwt.refresh-token-ttl-seconds:1209600}") long refreshTokenTtlSeconds) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.jwt = jwt;
        this.tx = new TransactionTemplate(transactionManager);
        this.refreshTokenTtlSeconds = refreshTokenTtlSeconds;
    }

    public OwnerAuthResponse register(RegisterOwnerRequest request) {
        String email = request.email().trim().toLowerCase(Locale.ROOT);
        if (accounts.findByEmail(email).isPresent()) {
            throw new ConflictException("Bu e-posta ile kayıtlı bir hesap zaten var.", "OWNER_EMAIL_TAKEN", Map.of());
        }
        return tx.execute(status -> {
            UUID id = accounts.register(email, request.phone().trim(), passwordEncoder.encode(request.password()),
                    request.fullName().trim());
            accounts.linkCards(id);
            return issue(accounts.findById(id).orElseThrow());
        });
    }

    public OwnerAuthResponse login(String email, String password) {
        OwnerAccountRepository.Credentials credentials = accounts.findByEmail(email.trim())
                .filter(c -> c.account().active() && passwordEncoder.matches(password, c.passwordHash()))
                .orElseThrow(() -> new BadCredentialsException(INVALID_CREDENTIALS));
        return tx.execute(status -> {
            accounts.linkCards(credentials.account().id());
            return issue(credentials.account());
        });
    }

    /**
     * Yenileme token'ı tek kullanımlıktır. Döndürme işlemsiz (otomatik commit) çağrılır: yeniden kullanılan token
     * ailesinin iptali, ardından fırlatılan 401 ile geri alınmasın.
     */
    public OwnerAuthResponse refresh(String rawRefreshToken) {
        String raw = newRefreshToken();
        UUID ownerId = accounts.rotateRefreshToken(hash(rawRefreshToken.trim()), hash(raw), refreshExpiry())
                .orElseThrow(() -> new BadCredentialsException(INVALID_TOKEN));
        OwnerAccount account = accounts.findById(ownerId).filter(OwnerAccount::active)
                .orElseThrow(() -> new BadCredentialsException(INVALID_TOKEN));
        return response(account, raw);
    }

    public void logout(OwnerPrincipal principal, String rawRefreshToken) {
        jwt.revokeAccessToken(principal.tokenId(), principal.tokenExpiresAt());
        if (rawRefreshToken != null && !rawRefreshToken.isBlank()) {
            accounts.revokeRefreshToken(principal.ownerAccountId(), hash(rawRefreshToken.trim()));
        }
    }

    public OwnerProfileResponse me(OwnerPrincipal principal) {
        OwnerAccount account = accounts.findById(principal.ownerAccountId()).filter(OwnerAccount::active)
                .orElseThrow(() -> new BadCredentialsException(INVALID_TOKEN));
        return profile(account);
    }

    private OwnerAuthResponse issue(OwnerAccount account) {
        String raw = newRefreshToken();
        accounts.storeRefreshToken(account.id(), hash(raw), UUID.randomUUID(), refreshExpiry());
        return response(account, raw);
    }

    private OwnerAuthResponse response(OwnerAccount account, String rawRefreshToken) {
        return new OwnerAuthResponse("Bearer", jwt.createOwnerAccessToken(account.id(), account.email()), rawRefreshToken,
                jwt.getAccessTokenTtlSeconds(), profile(account));
    }

    private OwnerProfileResponse profile(OwnerAccount account) {
        return new OwnerProfileResponse(account.id(), account.email(), account.fullName(), account.phone(),
                accounts.links(account.id()).stream()
                        .map(l -> new OwnerProfileResponse.OrganizationSummary(l.organizationId(), l.organizationName()))
                        .toList());
    }

    private OffsetDateTime refreshExpiry() {
        return OffsetDateTime.now(ZoneOffset.UTC).plusSeconds(refreshTokenTtlSeconds);
    }

    private static String newRefreshToken() {
        return "o." + UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "");
    }

    private static String hash(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algoritması bulunamadı.", ex);
        }
    }
}
