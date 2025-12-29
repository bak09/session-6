package com.example.gateway.controller;

import com.example.gateway.dto.AdminUserResponse;
import com.example.gateway.dto.UpdateUserRequest;
import com.example.gateway.dto.UpdateUserRoleRequest;
import com.example.gateway.service.AuthService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Mono;

import java.util.List;

@RestController
@RequestMapping(path = "/auth/admin", produces = MediaType.APPLICATION_JSON_VALUE)
public class AdminUserController {

    private final AuthService authService;

    public AdminUserController(AuthService authService) {
        this.authService = authService;
    }

    @GetMapping("/users")
    public Mono<List<AdminUserResponse>> listUsers() {
        return authService.listUsers();
    }

    @PatchMapping(path = "/users/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Mono<AdminUserResponse> updateUser(@PathVariable("id") String id, @RequestBody UpdateUserRequest request) {
        return authService.updateUser(id, request);
    }

    @PutMapping(path = "/users/{id}/role", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Mono<AdminUserResponse> setRole(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") String id,
            @RequestBody UpdateUserRoleRequest request
    ) {
        String selfId = jwt != null ? jwt.getSubject() : null;
        return authService.setUserRealmRole(id, request, selfId);
    }

    @DeleteMapping("/users/{id}")
    public Mono<ResponseEntity<Void>> deleteUser(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") String id
    ) {
        String selfId = jwt != null ? jwt.getSubject() : null;
        return authService.deleteUser(id, selfId).thenReturn(ResponseEntity.noContent().build());
    }
}

