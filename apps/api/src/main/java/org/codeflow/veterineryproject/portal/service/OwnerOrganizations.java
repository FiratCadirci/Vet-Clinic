package org.codeflow.veterineryproject.portal.service;

import jakarta.persistence.EntityNotFoundException;
import org.codeflow.veterineryproject.common.tenant.TenantContext;
import org.codeflow.veterineryproject.portal.model.OwnerLink;
import org.codeflow.veterineryproject.portal.repository.OwnerAccountRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * Sahibin bağlı olduğu organizasyonlarda iş çalıştırır. Her organizasyon için tenant bağlamı (organizasyon, oradaki
 * app_user, şube yok) kurulur ve işlem bu bağlamla başlar; böylece okuma/yazma yalnız sahip RLS politikalarının
 * izin verdiği satırları görür. Bir organizasyondaki hata ya da 404 diğerini etkilemez (ayrı işlem).
 * Tenant kimliği istekten alınmaz: organizasyon listesi token'daki hesaptan veritabanında çözülür.
 */
@Component
public class OwnerOrganizations {

    private final OwnerAccountRepository accounts;
    private final TransactionTemplate readTx;
    private final TransactionTemplate writeTx;

    public OwnerOrganizations(OwnerAccountRepository accounts, PlatformTransactionManager transactionManager) {
        this.accounts = accounts;
        this.readTx = new TransactionTemplate(transactionManager);
        this.readTx.setReadOnly(true);
        this.writeTx = new TransactionTemplate(transactionManager);
    }

    public List<OwnerLink> links(UUID ownerAccountId) {
        return accounts.links(ownerAccountId);
    }

    /** Organizasyon sahibin bağlı olduğu organizasyonlardan biri değilse 404 (varlığı da sızdırılmaz). */
    public OwnerLink require(UUID ownerAccountId, UUID organizationId) {
        return links(ownerAccountId).stream().filter(l -> l.organizationId().equals(organizationId)).findFirst()
                .orElseThrow(() -> new EntityNotFoundException("Klinik bulunamadı."));
    }

    public <T> T read(OwnerLink link, Supplier<T> work) {
        return run(link, readTx, work);
    }

    public <T> T write(OwnerLink link, Supplier<T> work) {
        return run(link, writeTx, work);
    }

    /** Tüm bağlı organizasyonlardan toplanan sonuç (bağlantı sırasıyla: organizasyon adı). */
    public <T> List<T> readAll(UUID ownerAccountId, Function<OwnerLink, List<T>> work) {
        List<T> result = new ArrayList<>();
        for (OwnerLink link : links(ownerAccountId)) {
            result.addAll(read(link, () -> work.apply(link)));
        }
        return result;
    }

    /**
     * Kaydı bulunduğu organizasyonda işler. Kimlikler organizasyonlar arasında tekil olduğu için ilk eşleşme yeterlidir;
     * iş boş döner ya da 404 fırlatırsa sıradaki organizasyona geçilir; hiçbirinde sahibin kaydı değilse 404.
     */
    public <T> T findInAny(UUID ownerAccountId, boolean write, Function<OwnerLink, Optional<T>> work, String notFoundMessage) {
        for (OwnerLink link : links(ownerAccountId)) {
            Optional<T> found;
            try {
                found = run(link, write ? writeTx : readTx, () -> work.apply(link));
            } catch (EntityNotFoundException notInThisOrganization) {
                // Bu organizasyonda yok (işlem geri alındı); sıradakine bakılır.
                continue;
            }
            if (found.isPresent()) {
                return found.get();
            }
        }
        throw new EntityNotFoundException(notFoundMessage);
    }

    private static <T> T run(OwnerLink link, TransactionTemplate tx, Supplier<T> work) {
        try (TenantContext.Scope ignored = TenantContext.withTenant(link.organizationId(), link.appUserId(), null)) {
            return tx.execute(status -> work.get());
        }
    }
}
