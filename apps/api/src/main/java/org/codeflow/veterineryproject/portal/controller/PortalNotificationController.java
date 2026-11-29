package org.codeflow.veterineryproject.portal.controller;

import jakarta.validation.Valid;
import org.codeflow.veterineryproject.auth.security.OwnerPrincipal;
import org.codeflow.veterineryproject.common.pagination.PageResponse;
import org.codeflow.veterineryproject.notification.dto.MarkAllReadResponse;
import org.codeflow.veterineryproject.notification.dto.PreferenceResponse;
import org.codeflow.veterineryproject.notification.dto.RegisterPushDeviceRequest;
import org.codeflow.veterineryproject.notification.dto.UnreadCountResponse;
import org.codeflow.veterineryproject.notification.dto.UpdatePreferencesRequest;
import org.codeflow.veterineryproject.portal.dto.PortalNotificationResponse;
import org.codeflow.veterineryproject.portal.service.PortalNotificationService;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Sahibin uygulama içi bildirimleri, bildirim tercihleri ve push cihazı (FG-I1, FG-I2); tüm kliniklerden birleşik. */
@RestController
@RequestMapping("/api/portal/notifications")
@PreAuthorize("hasAuthority('" + OwnerPrincipal.AUTHORITY + "')")
public class PortalNotificationController {

    private final PortalNotificationService service;

    public PortalNotificationController(PortalNotificationService service) {
        this.service = service;
    }

    @GetMapping
    public PageResponse<PortalNotificationResponse> list(@AuthenticationPrincipal OwnerPrincipal owner,
                                                         @RequestParam(defaultValue = "false") boolean unreadOnly,
                                                         @RequestParam(defaultValue = "0") int page,
                                                         @RequestParam(defaultValue = "20") int size) {
        return service.list(owner.ownerAccountId(), unreadOnly, page, size);
    }

    @GetMapping("/unread-count")
    public UnreadCountResponse unreadCount(@AuthenticationPrincipal OwnerPrincipal owner) {
        return service.unreadCount(owner.ownerAccountId());
    }

    @PatchMapping("/{id}/read")
    public PortalNotificationResponse markRead(@AuthenticationPrincipal OwnerPrincipal owner, @PathVariable UUID id) {
        return service.markRead(owner.ownerAccountId(), id);
    }

    @PostMapping("/read-all")
    public MarkAllReadResponse markAllRead(@AuthenticationPrincipal OwnerPrincipal owner) {
        return service.markAllRead(owner.ownerAccountId());
    }

    @GetMapping("/preferences")
    public List<PreferenceResponse> preferences(@AuthenticationPrincipal OwnerPrincipal owner) {
        return service.preferences(owner.ownerAccountId());
    }

    @PutMapping("/preferences")
    public List<PreferenceResponse> updatePreferences(@AuthenticationPrincipal OwnerPrincipal owner,
                                                      @Valid @RequestBody UpdatePreferencesRequest request) {
        return service.updatePreferences(owner.ownerAccountId(), request);
    }

    @PostMapping("/devices")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void registerDevice(@AuthenticationPrincipal OwnerPrincipal owner,
                               @Valid @RequestBody RegisterPushDeviceRequest request) {
        service.registerDevice(owner.ownerAccountId(), request);
    }

    @DeleteMapping("/devices/{token}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unregisterDevice(@AuthenticationPrincipal OwnerPrincipal owner, @PathVariable String token) {
        service.unregisterDevice(owner.ownerAccountId(), token);
    }
}
