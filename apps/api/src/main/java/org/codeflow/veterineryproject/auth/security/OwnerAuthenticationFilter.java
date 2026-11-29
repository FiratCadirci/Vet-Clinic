package org.codeflow.veterineryproject.auth.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.codeflow.veterineryproject.auth.service.JwtTokenService;
import org.codeflow.veterineryproject.common.time.ApiDateTime;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Set;

/**
 * Hayvan sahibi portalı (/api/portal/**) kimlik doğrulaması (FG-H4). Yalnız OWNER_ACCESS türündeki token kabul edilir:
 * personel ya da platform token'ı burada, sahip token'ı personel uçlarında (JwtAuthenticationFilter) 401 alır.
 * Tenant bağlamı burada kurulmaz; portal servisleri sahibin bağlı olduğu her organizasyon için ayrı ayrı kurar.
 */
@Component
public class OwnerAuthenticationFilter extends OncePerRequestFilter {

    public static final String PATH_PREFIX = "/api/portal/";
    private static final Set<String> PUBLIC_PATHS = Set.of(
            "/api/portal/auth/register", "/api/portal/auth/login", "/api/portal/auth/refresh");

    private final JwtTokenService jwtTokenService;

    public OwnerAuthenticationFilter(JwtTokenService jwtTokenService) {
        this.jwtTokenService = jwtTokenService;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path == null || !path.startsWith(PATH_PREFIX) || PUBLIC_PATHS.contains(path)
                || HttpMethod.OPTIONS.matches(request.getMethod());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        OwnerPrincipal principal;
        try {
            String authorization = request.getHeader(HttpHeaders.AUTHORIZATION);
            if (authorization == null || !authorization.startsWith("Bearer ")) {
                throw new org.springframework.security.authentication.BadCredentialsException("Kimlik doğrulama başarısız.");
            }
            JwtTokenService.OwnerTokenPayload payload =
                    jwtTokenService.parseOwnerToken(authorization.substring("Bearer ".length()).trim());
            principal = new OwnerPrincipal(payload.ownerAccountId(), payload.email(), payload.jti(), payload.expiresAt());
        } catch (AuthenticationException ex) {
            writeUnauthorized(request, response, ex.getMessage());
            return;
        }
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                principal, null, List.of(new SimpleGrantedAuthority(OwnerPrincipal.AUTHORITY))));
        try {
            filterChain.doFilter(request, response);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    private static void writeUnauthorized(HttpServletRequest request, HttpServletResponse response, String message)
            throws IOException {
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json");
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"timestamp\":\"" + ApiDateTime.format(Instant.now()) + "\",\"status\":401"
                + ",\"code\":\"UNAUTHORIZED\",\"message\":\"" + escape(message)
                + "\",\"path\":\"" + escape(request.getRequestURI()) + "\"}");
    }

    private static String escape(String value) {
        return value == null ? "" : value.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
