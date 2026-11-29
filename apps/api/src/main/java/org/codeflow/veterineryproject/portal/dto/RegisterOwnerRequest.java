package org.codeflow.veterineryproject.portal.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Mobil kayıt. E-posta ve telefon klinikteki müşteri kartıyla eşleşirse kart hesaba bağlanır (FG-B3). */
public record RegisterOwnerRequest(
        @NotBlank(message = "Ad soyad zorunludur.")
        @Size(max = 200, message = "Ad soyad en fazla 200 karakter olabilir.")
        String fullName,
        @NotBlank(message = "E-posta zorunludur.")
        @Email(message = "Geçerli bir e-posta adresi girin.")
        @Size(max = 254, message = "E-posta en fazla 254 karakter olabilir.")
        String email,
        @NotBlank(message = "Telefon zorunludur.")
        @Pattern(regexp = "^[+0-9 ()-]{10,20}$", message = "Geçerli bir telefon numarası girin (örn. 05xx xxx xx xx).")
        String phone,
        @NotBlank(message = "Parola zorunludur.")
        @Size(min = 8, max = 72, message = "Parola 8-72 karakter olmalıdır.")
        String password
) {
}
