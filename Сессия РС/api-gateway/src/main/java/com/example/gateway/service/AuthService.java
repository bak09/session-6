package com.example.gateway.service;

import com.example.gateway.config.KeycloakProperties;
import com.example.gateway.dto.AdminUserResponse;
import com.example.gateway.dto.LoginRequest;
import com.example.gateway.dto.LoginResponse;
import com.example.gateway.dto.LogoutRequest;
import com.example.gateway.dto.RefreshRequest;
import com.example.gateway.dto.RegisterRequest;
import com.example.gateway.dto.UpdateUserRequest;
import com.example.gateway.dto.UpdateUserRoleRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import org.springframework.web.server.ResponseStatusException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final WebClient webClient;
    private final KeycloakProperties props;

    public AuthService(WebClient keycloakWebClient, KeycloakProperties props) {
        this.webClient = keycloakWebClient;
        this.props = props;
    }

    public Mono<LoginResponse> login(LoginRequest request) {
        String url = String.format("%s/realms/%s/protocol/openid-connect/token",
                props.getBaseUrl(), props.getRealm());

        return webClient.post()
                .uri(url)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(BodyInserters.fromFormData("grant_type", "password")
                        .with("client_id", props.getClientId())
                        .with("client_secret", props.getClientSecret())
                        .with("username", request.username())
                        .with("password", request.password()))
                .retrieve()
                .bodyToMono(LoginResponse.class)
                .onErrorMap(WebClientResponseException.Unauthorized.class, e ->
                        new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username or password", e))
                .onErrorMap(WebClientResponseException.BadRequest.class, e ->
                        new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid login request", e))
                .onErrorMap(WebClientResponseException.class, e ->
                        new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Keycloak token request failed", e));
    }

    public Mono<LoginResponse> refresh(RefreshRequest request) {
        String url = String.format("%s/realms/%s/protocol/openid-connect/token",
                props.getBaseUrl(), props.getRealm());

        return webClient.post()
                .uri(url)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(BodyInserters.fromFormData("grant_type", "refresh_token")
                        .with("client_id", props.getClientId())
                        .with("client_secret", props.getClientSecret())
                        .with("refresh_token", request.refreshToken()))
                .retrieve()
                .bodyToMono(LoginResponse.class)
                .onErrorMap(WebClientResponseException.Unauthorized.class, e ->
                        new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token", e))
                .onErrorMap(WebClientResponseException.BadRequest.class, e ->
                        new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid refresh request", e))
                .onErrorMap(WebClientResponseException.class, e ->
                        new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Keycloak refresh token request failed", e));
    }

    public Mono<Void> logout(LogoutRequest request) {
        String url = String.format("%s/realms/%s/protocol/openid-connect/logout",
                props.getBaseUrl(), props.getRealm());

        return webClient.post()
                .uri(url)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(BodyInserters.fromFormData("client_id", props.getClientId())
                        .with("client_secret", props.getClientSecret())
                        .with("refresh_token", request.refreshToken()))
                .retrieve()
                .bodyToMono(Void.class)
                .onErrorMap(WebClientResponseException.class, e ->
                        new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Keycloak logout request failed", e));
    }

    public Mono<Void> register(RegisterRequest request) {
        return obtainAdminToken()
                .flatMap(adminToken -> ensureRealmRole(adminToken, "USER")
                        .then(createUser(adminToken, request))
                        .flatMap(userId -> setUserPassword(adminToken, userId, request.password())
                                .then(assignRealmRoleToUserId(adminToken, userId, "USER"))))
                .then();
    }

    public Mono<List<AdminUserResponse>> listUsers() {
        return obtainAdminToken()
                .flatMap(adminToken -> {
                    String url = String.format("%s/admin/realms/%s/users?max=1000",
                            props.getBaseUrl(), props.getRealm());

                    return webClient.get()
                            .uri(url)
                            .header("Authorization", "Bearer " + adminToken)
                            .retrieve()
                            .bodyToFlux(Map.class)
                            .flatMap(userMap -> toAdminUserResponse(adminToken, userMap), 8)
                            .collectList();
                });
    }

    public Mono<AdminUserResponse> updateUser(String id, UpdateUserRequest request) {
        return obtainAdminToken()
                .flatMap(adminToken -> {
                    String getUrl = String.format("%s/admin/realms/%s/users/%s",
                            props.getBaseUrl(), props.getRealm(), id);

                    return webClient.get()
                            .uri(getUrl)
                            .header("Authorization", "Bearer " + adminToken)
                            .retrieve()
                            .bodyToMono(Map.class)
                            .flatMap(existing -> {
                                Map<String, Object> updated = new HashMap<>();
                                updated.putAll((Map) existing);
                                if (request != null) {
                                    if (request.username() != null) updated.put("username", request.username().trim());
                                    if (request.email() != null) updated.put("email", request.email().trim());
                                    if (request.firstName() != null) updated.put("firstName", request.firstName().trim());
                                    if (request.lastName() != null) updated.put("lastName", request.lastName().trim());
                                    if (request.enabled() != null) updated.put("enabled", request.enabled());
                                }

                                return webClient.put()
                                        .uri(getUrl)
                                        .header("Authorization", "Bearer " + adminToken)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .bodyValue(updated)
                                        .retrieve()
                                        .bodyToMono(Void.class)
                                        .then(toAdminUserResponse(adminToken, updated));
                            });
                });
    }

    public Mono<AdminUserResponse> setUserRealmRole(String id, UpdateUserRoleRequest request, String selfId) {
        String desired = normalizeRole(request != null ? request.role() : null);
        if (desired == null) {
            return Mono.error(new ResponseStatusException(HttpStatus.BAD_REQUEST, "Role must be USER or ADMIN"));
        }
        if (selfId != null && selfId.equals(id) && "USER".equals(desired)) {
            return Mono.error(new ResponseStatusException(HttpStatus.BAD_REQUEST, "You cannot remove your own ADMIN role"));
        }

        return obtainAdminToken()
                .flatMap(adminToken -> ensureRealmRole(adminToken, "USER")
                        .then(ensureRealmRole(adminToken, "ADMIN"))
                        .then(Mono.zip(
                                getRealmRoleRepresentation(adminToken, "USER"),
                                getRealmRoleRepresentation(adminToken, "ADMIN"),
                                getUserRealmRoleNames(adminToken, id)
                        ))
                        .flatMap(tuple -> {
                            Map userRole = tuple.getT1();
                            Map adminRole = tuple.getT2();
                            List<String> currentRoles = tuple.getT3();

                            List<Map> toRemove = new ArrayList<>();
                            List<Map> toAdd = new ArrayList<>();

                            if ("ADMIN".equals(desired)) {
                                if (!currentRoles.contains("ADMIN")) toAdd.add(adminRole);
                                if (currentRoles.contains("USER")) toRemove.add(userRole);
                            } else {
                                if (!currentRoles.contains("USER")) toAdd.add(userRole);
                                if (currentRoles.contains("ADMIN")) toRemove.add(adminRole);
                            }

                            Mono<Void> remove = toRemove.isEmpty()
                                    ? Mono.empty()
                                    : removeRealmRolesFromUser(adminToken, id, toRemove);

                            Mono<Void> add = toAdd.isEmpty()
                                    ? Mono.empty()
                                    : addRealmRolesToUser(adminToken, id, toAdd);

                            return remove.then(add).then(fetchAdminUserById(adminToken, id));
                        }));
    }

    public Mono<Void> deleteUser(String id, String selfId) {
        if (selfId != null && selfId.equals(id)) {
            return Mono.error(new ResponseStatusException(HttpStatus.BAD_REQUEST, "You cannot delete your own account"));
        }
        return obtainAdminToken()
                .flatMap(adminToken -> {
                    String url = String.format("%s/admin/realms/%s/users/%s",
                            props.getBaseUrl(), props.getRealm(), id);
                    return webClient.delete()
                            .uri(url)
                            .header("Authorization", "Bearer " + adminToken)
                            .retrieve()
                            .bodyToMono(Void.class);
                });
    }

    public Mono<Void> bootstrapRoles() {
        return obtainAdminToken()
                .flatMap(adminToken -> ensureRealmRole(adminToken, "USER")
                        .then(ensureRealmRole(adminToken, "ADMIN")))
                .timeout(Duration.ofSeconds(30))
                .onErrorResume(e -> {
                    log.warn("Keycloak bootstrap skipped: {}", e.getMessage());
                    return Mono.empty();
                });
    }

    private Mono<String> obtainAdminToken() {
        String url = String.format("%s/realms/%s/protocol/openid-connect/token",
                props.getBaseUrl(), props.getAdminRealm());

        return webClient.post()
                .uri(url)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(BodyInserters.fromFormData("grant_type", "password")
                        .with("client_id", props.getAdminClientId())
                        .with("username", props.getAdminUsername())
                        .with("password", props.getAdminPassword()))
                .retrieve()
                .bodyToMono(Map.class)
                .map(map -> (String) map.get("access_token"))
                .switchIfEmpty(Mono.error(new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        "Keycloak admin token not returned"
                )))
                .onErrorMap(WebClientResponseException.class, e ->
                        new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Keycloak admin token request failed", e));
    }

    private Mono<Void> ensureRealmRole(String adminToken, String roleName) {
        String url = String.format("%s/admin/realms/%s/roles/%s",
                props.getBaseUrl(), props.getRealm(), roleName);

        return webClient.get()
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .retrieve()
                .bodyToMono(Map.class)
                .then()
                .onErrorResume(WebClientResponseException.NotFound.class, e -> {
                    String createUrl = String.format("%s/admin/realms/%s/roles",
                            props.getBaseUrl(), props.getRealm());
                    return webClient.post()
                            .uri(createUrl)
                            .header("Authorization", "Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .bodyValue(Map.of("name", roleName))
                            .retrieve()
                            .bodyToMono(Void.class);
                });
    }

    private Mono<Void> assignRealmRoleToUsername(String adminToken, String username, String roleName) {
        String lookupUrl = String.format("%s/admin/realms/%s/users?username=%s&exact=true",
                props.getBaseUrl(), props.getRealm(), username);

        return webClient.get()
                .uri(lookupUrl)
                .header("Authorization", "Bearer " + adminToken)
                .retrieve()
                .bodyToMono(java.util.List.class)
                .flatMap(list -> {
                    if (list == null || list.isEmpty()) {
                        return Mono.empty();
                    }
                    Object first = list.get(0);
                    if (!(first instanceof Map<?, ?> map)) {
                        return Mono.empty();
                    }
                    Object id = map.get("id");
                    return id instanceof String userId
                            ? assignRealmRoleToUserId(adminToken, userId, roleName)
                            : Mono.empty();
                });
    }

    private Mono<Void> assignRealmRoleToUserId(String adminToken, String userId, String roleName) {
        String roleUrl = String.format("%s/admin/realms/%s/roles/%s",
                props.getBaseUrl(), props.getRealm(), roleName);
        String mappingUrl = String.format("%s/admin/realms/%s/users/%s/role-mappings/realm",
                props.getBaseUrl(), props.getRealm(), userId);

        return webClient.get()
                .uri(roleUrl)
                .header("Authorization", "Bearer " + adminToken)
                .retrieve()
                .bodyToMono(Map.class)
                .flatMap(roleRep -> webClient.post()
                        .uri(mappingUrl)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(java.util.List.of(roleRep))
                        .retrieve()
                        .bodyToMono(Void.class));
    }

    private Mono<AdminUserResponse> fetchAdminUserById(String adminToken, String id) {
        String url = String.format("%s/admin/realms/%s/users/%s",
                props.getBaseUrl(), props.getRealm(), id);
        return webClient.get()
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .retrieve()
                .bodyToMono(Map.class)
                .flatMap(userMap -> toAdminUserResponse(adminToken, userMap));
    }

    private Mono<AdminUserResponse> toAdminUserResponse(String adminToken, Map userMap) {
        Object idObj = userMap.get("id");
        Object usernameObj = userMap.get("username");
        Object emailObj = userMap.get("email");
        Object firstNameObj = userMap.get("firstName");
        Object lastNameObj = userMap.get("lastName");
        Object enabledObj = userMap.get("enabled");

        String id = idObj instanceof String s ? s : null;
        String username = usernameObj instanceof String s ? s : null;
        String email = emailObj instanceof String s ? s : null;
        String firstName = firstNameObj instanceof String s ? s : null;
        String lastName = lastNameObj instanceof String s ? s : null;
        boolean enabled = enabledObj instanceof Boolean b && b;

        if (id == null) {
            return Mono.just(new AdminUserResponse(null, username, email, firstName, lastName, enabled, List.of()));
        }

        return getUserRealmRoleNames(adminToken, id)
                .map(roles -> new AdminUserResponse(id, username, email, firstName, lastName, enabled, roles));
    }

    private Mono<List<String>> getUserRealmRoleNames(String adminToken, String userId) {
        String url = String.format("%s/admin/realms/%s/users/%s/role-mappings/realm",
                props.getBaseUrl(), props.getRealm(), userId);

        return webClient.get()
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .retrieve()
                .bodyToMono(List.class)
                .map(list -> {
                    if (list == null) return List.<String>of();
                    List<String> names = new ArrayList<>();
                    for (Object item : list) {
                        if (!(item instanceof Map<?, ?> map)) continue;
                        Object name = map.get("name");
                        if (name instanceof String s) {
                            String n = s.trim();
                            if ("USER".equalsIgnoreCase(n) || "ADMIN".equalsIgnoreCase(n)) {
                                names.add(n.toUpperCase());
                            }
                        }
                    }
                    return names;
                })
                .onErrorResume(WebClientResponseException.NotFound.class, e -> Mono.just(List.of()));
    }

    private Mono<Map> getRealmRoleRepresentation(String adminToken, String roleName) {
        String url = String.format("%s/admin/realms/%s/roles/%s",
                props.getBaseUrl(), props.getRealm(), roleName);
        return webClient.get()
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .retrieve()
                .bodyToMono(Map.class);
    }

    private Mono<Void> addRealmRolesToUser(String adminToken, String userId, List<Map> roleReps) {
        String url = String.format("%s/admin/realms/%s/users/%s/role-mappings/realm",
                props.getBaseUrl(), props.getRealm(), userId);
        return webClient.post()
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(roleReps)
                .retrieve()
                .bodyToMono(Void.class);
    }

    private Mono<Void> removeRealmRolesFromUser(String adminToken, String userId, List<Map> roleReps) {
        String url = String.format("%s/admin/realms/%s/users/%s/role-mappings/realm",
                props.getBaseUrl(), props.getRealm(), userId);
        return webClient.method(HttpMethod.DELETE)
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(roleReps)
                .retrieve()
                .bodyToMono(Void.class);
    }

    private static String normalizeRole(String role) {
        if (role == null) return null;
        String normalized = role.trim().toUpperCase();
        if ("USER".equals(normalized) || "ADMIN".equals(normalized)) return normalized;
        return null;
    }

    private Mono<String> createUser(String adminToken, RegisterRequest req) {
        String url = String.format("%s/admin/realms/%s/users",
                props.getBaseUrl(), props.getRealm());

        Map<String, Object> body = Map.of(
                "username", req.username(),
                "email", req.email(),
                "firstName", req.firstName(),
                "lastName", req.lastName(),
                "enabled", true
        );

        return webClient.post()
                .uri(url)
                .contentType(MediaType.APPLICATION_JSON)
                .header("Authorization", "Bearer " + adminToken)
                .bodyValue(body)
                .exchangeToMono(response -> {
                    if (response.statusCode().is2xxSuccessful()) {
                        String location = response.headers().asHttpHeaders().getFirst("Location");
                        String userId = location != null ? location.substring(location.lastIndexOf('/') + 1) : null;
                        return Mono.justOrEmpty(userId);
                    }
                    if (response.statusCode().value() == 409) {
                        return Mono.error(new ResponseStatusException(
                                HttpStatus.CONFLICT,
                                "User already exists"
                        ));
                    }
                    return response.bodyToMono(String.class).flatMap(err -> {
                        log.error("Failed to create user: {}", err);
                        return Mono.error(new ResponseStatusException(
                                HttpStatus.BAD_GATEWAY,
                                "Keycloak user create failed"
                        ));
                    });
                });
    }

    private Mono<Void> setUserPassword(String adminToken, String userId, String password) {
        if (userId == null) {
            return Mono.error(new RuntimeException("User ID is null"));
        }
        String url = String.format("%s/admin/realms/%s/users/%s/reset-password",
                props.getBaseUrl(), props.getRealm(), userId);

        Map<String, Object> body = Map.of(
                "type", "password",
                "value", password,
                "temporary", false
        );

        return webClient.put()
                .uri(url)
                .header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(body)
                .retrieve()
                .bodyToMono(Void.class);
    }
}
