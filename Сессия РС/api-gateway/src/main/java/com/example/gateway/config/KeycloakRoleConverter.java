package com.example.gateway.config;

import org.springframework.core.convert.converter.Converter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import reactor.core.publisher.Mono;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static java.util.Collections.emptyList;

public class KeycloakRoleConverter implements Converter<Jwt, Mono<Collection<GrantedAuthority>>> {

    private final String clientId;

    public KeycloakRoleConverter(String clientId) {
        this.clientId = clientId;
    }

    @Override
    public Mono<Collection<GrantedAuthority>> convert(Jwt jwt) {
        Set<GrantedAuthority> authorities = new HashSet<>();

        authorities.addAll(extractRealmRoles(jwt));
        authorities.addAll(extractClientRoles(jwt, clientId));

        return Mono.just(authorities);
    }

    private static Collection<GrantedAuthority> extractRealmRoles(Jwt jwt) {
        Object claim = jwt.getClaim("realm_access");
        if (!(claim instanceof Map<?, ?> realmAccess)) {
            return emptyList();
        }
        Object roles = realmAccess.get("roles");
        if (!(roles instanceof List<?> roleList)) {
            return emptyList();
        }
        return roleList.stream()
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .map(KeycloakRoleConverter::toRoleAuthority)
                .toList();
    }

    private static Collection<GrantedAuthority> extractClientRoles(Jwt jwt, String clientId) {
        if (clientId == null || clientId.isBlank()) {
            return emptyList();
        }
        Object claim = jwt.getClaim("resource_access");
        if (!(claim instanceof Map<?, ?> resourceAccess)) {
            return emptyList();
        }
        Object clientAccess = resourceAccess.get(clientId);
        if (!(clientAccess instanceof Map<?, ?> clientAccessMap)) {
            return emptyList();
        }
        Object roles = clientAccessMap.get("roles");
        if (!(roles instanceof List<?> roleList)) {
            return emptyList();
        }
        return roleList.stream()
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .map(KeycloakRoleConverter::toRoleAuthority)
                .toList();
    }

    private static GrantedAuthority toRoleAuthority(String role) {
        String normalized = role.trim().toUpperCase();
        if (normalized.startsWith("ROLE_")) {
            return new SimpleGrantedAuthority(normalized);
        }
        return new SimpleGrantedAuthority("ROLE_" + normalized);
    }
}

