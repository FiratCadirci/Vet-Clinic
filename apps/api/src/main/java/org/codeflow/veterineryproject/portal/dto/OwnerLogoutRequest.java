package org.codeflow.veterineryproject.portal.dto;

/** Çıkış: verilirse yenileme token'ının ailesi de iptal edilir. */
public record OwnerLogoutRequest(String refreshToken) {
}
