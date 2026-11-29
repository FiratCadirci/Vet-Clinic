package org.codeflow.veterineryproject.portal.controller;

import jakarta.validation.Valid;
import org.codeflow.veterineryproject.auth.security.OwnerPrincipal;
import org.codeflow.veterineryproject.portal.dto.OwnerAuthResponse;
import org.codeflow.veterineryproject.portal.dto.OwnerLoginRequest;
import org.codeflow.veterineryproject.portal.dto.OwnerLogoutRequest;
import org.codeflow.veterineryproject.portal.dto.OwnerProfileResponse;
import org.codeflow.veterineryproject.portal.dto.OwnerRefreshRequest;
import org.codeflow.veterineryproject.portal.dto.RegisterOwnerRequest;
import org.codeflow.veterineryproject.portal.service.OwnerAuthService;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Hayvan sahibi hesabı (mobil): kayıt/giriş/yenileme herkese açık; me ve çıkış sahip token'ı ister. */
@RestController
@RequestMapping("/api/portal/auth")
public class PortalAuthController {

    private static final String OWNER = "hasAuthority('" + OwnerPrincipal.AUTHORITY + "')";

    private final OwnerAuthService service;

    public PortalAuthController(OwnerAuthService service) {
        this.service = service;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public OwnerAuthResponse register(@Valid @RequestBody RegisterOwnerRequest request) {
        return service.register(request);
    }

    @PostMapping("/login")
    public OwnerAuthResponse login(@Valid @RequestBody OwnerLoginRequest request) {
        return service.login(request.email(), request.password());
    }

    @PostMapping("/refresh")
    public OwnerAuthResponse refresh(@Valid @RequestBody OwnerRefreshRequest request) {
        return service.refresh(request.refreshToken());
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize(OWNER)
    public void logout(@AuthenticationPrincipal OwnerPrincipal principal,
                       @RequestBody(required = false) OwnerLogoutRequest request) {
        service.logout(principal, request == null ? null : request.refreshToken());
    }

    @GetMapping("/me")
    @PreAuthorize(OWNER)
    public OwnerProfileResponse me(@AuthenticationPrincipal OwnerPrincipal principal) {
        return service.me(principal);
    }
}
