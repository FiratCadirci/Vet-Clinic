package org.codeflow.veterineryproject.portal.model;

import java.util.UUID;

/** Organizasyondan bağımsız hayvan sahibi hesabı (mobil uygulama kimliği). */
public record OwnerAccount(UUID id, String email, String phone, String fullName, boolean active) {
}
