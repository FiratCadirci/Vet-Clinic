package org.codeflow.veterineryproject.auth.security;

import org.codeflow.veterineryproject.auth.service.JwtTokenService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/** FG-H4: portal yalnız OWNER_ACCESS token'ı kabul eder; sahip token'ı personel filtresinde geçersizdir. */
class OwnerAuthenticationFilterTest {

    private final JwtTokenService jwt = new JwtTokenService("test-secret-key-with-at-least-32-characters!!", 900);
    private final OwnerAuthenticationFilter filter = new OwnerAuthenticationFilter(jwt);

    @Test
    void ownerTokenAuthenticatesPortalRequest() throws Exception {
        UUID owner = UUID.randomUUID();
        MockHttpServletRequest request = portal("/api/portal/pets", jwt.createOwnerAccessToken(owner, "a@b.c"));
        AtomicReference<Object> principal = new AtomicReference<>();
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain(new jakarta.servlet.http.HttpServlet() {
            @Override
            protected void service(jakarta.servlet.http.HttpServletRequest req, jakarta.servlet.http.HttpServletResponse res) {
                principal.set(org.springframework.security.core.context.SecurityContextHolder.getContext()
                        .getAuthentication().getPrincipal());
            }
        }));

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(principal.get()).isInstanceOf(OwnerPrincipal.class);
        assertThat(((OwnerPrincipal) principal.get()).ownerAccountId()).isEqualTo(owner);
    }

    @Test
    void staffAndPlatformTokensAreRejectedOnPortal() throws Exception {
        String staff = jwt.createAccessToken(staffUser(), List.of(UUID.randomUUID()), List.of("clients.read"));
        String platform = jwt.createPlatformAccessToken(UUID.randomUUID(), "p@x.y");
        for (String token : List.of(staff, platform)) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(portal("/api/portal/pets", token), response, new MockFilterChain());
            assertThat(response.getStatus()).isEqualTo(401);
        }
    }

    @Test
    void ownerTokenIsNotAStaffAccessToken() {
        String token = jwt.createOwnerAccessToken(UUID.randomUUID(), "a@b.c");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jwt.parseAccessToken(token))
                .isInstanceOf(org.springframework.security.authentication.BadCredentialsException.class);
    }

    @Test
    void publicPortalAuthAndNonPortalPathsAreNotFiltered() throws Exception {
        for (String path : List.of("/api/portal/auth/login", "/api/portal/auth/register", "/api/v1/clients")) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(new MockHttpServletRequest("POST", path), response, new MockFilterChain());
            assertThat(response.getStatus()).isEqualTo(200);
        }
    }

    private static MockHttpServletRequest portal(String path, String token) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
        request.setRequestURI(path);
        request.addHeader("Authorization", "Bearer " + token);
        return request;
    }

    private static org.codeflow.veterineryproject.user.model.AppUser staffUser() {
        org.codeflow.veterineryproject.user.model.AppUser user = new org.codeflow.veterineryproject.user.model.AppUser();
        user.setId(UUID.randomUUID());
        user.setOrganizationId(UUID.randomUUID());
        return user;
    }
}
