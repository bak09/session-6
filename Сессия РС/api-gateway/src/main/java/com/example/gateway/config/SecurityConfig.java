package com.example.gateway.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.converter.Converter;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.web.server.SecurityWebFilterChain;
import reactor.core.publisher.Mono;

import java.util.Collection;

/**
 * RBAC (WebFlux үшін): Gateway Reactive, сондықтан SecurityWebFilterChain қолданамыз.
 * /files/** және /process/** — тек аутентификацияланғандар үшін; /actuator/** ашық.
 * JWT Keycloak-тен тексеріледі (Resource Server).
 */
@Configuration
@ConditionalOnProperty(name = "security.enabled", havingValue = "true", matchIfMissing = true)
public class SecurityConfig {

    @Value("${security.permit-actuator:true}")
    private boolean permitActuator;

    @Value("${keycloak.client-id:gateway}")
    private String keycloakClientId;

    @Bean
    public SecurityWebFilterChain springSecurityFilterChain(ServerHttpSecurity http) {
        Converter<Jwt, Mono<Collection<GrantedAuthority>>> authoritiesConverter =
                new KeycloakRoleConverter(keycloakClientId);

        Converter<Jwt, Mono<JwtAuthenticationToken>> authenticationConverter = jwt ->
                authoritiesConverter.convert(jwt).map(authorities -> new JwtAuthenticationToken(jwt, authorities));

        ServerHttpSecurity.AuthorizeExchangeSpec authorize = http
            .csrf(ServerHttpSecurity.CsrfSpec::disable)
            .authorizeExchange();

        if (permitActuator) {
            authorize = authorize.pathMatchers("/actuator/**").permitAll();
        }

        authorize
            .pathMatchers(HttpMethod.POST, "/auth/login", "/auth/register", "/auth/refresh", "/auth/logout").permitAll()
            .pathMatchers("/auth/admin/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.GET, "/files/**").hasAnyRole("USER", "ADMIN")
            .pathMatchers(HttpMethod.POST, "/files/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.PATCH, "/files/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.PUT, "/files/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.DELETE, "/files/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.GET, "/categories/**").hasAnyRole("USER", "ADMIN")
            .pathMatchers(HttpMethod.POST, "/categories/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.PATCH, "/categories/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.PUT, "/categories/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.DELETE, "/categories/**").hasRole("ADMIN")
            .pathMatchers(HttpMethod.GET, "/favorites/**").hasAnyRole("USER", "ADMIN")
            .pathMatchers(HttpMethod.POST, "/favorites/**").hasAnyRole("USER", "ADMIN")
            .pathMatchers(HttpMethod.DELETE, "/favorites/**").hasAnyRole("USER", "ADMIN")
            .pathMatchers("/process/**").hasAnyRole("USER", "ADMIN")
            .anyExchange().denyAll();

        return http
            .oauth2ResourceServer(oauth2 -> oauth2.jwt(jwt -> jwt.jwtAuthenticationConverter(authenticationConverter)))
            .build();
    }
}
