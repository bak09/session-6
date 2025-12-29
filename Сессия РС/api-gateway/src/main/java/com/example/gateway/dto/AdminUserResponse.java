package com.example.gateway.dto;

import java.util.List;

public record AdminUserResponse(
        String id,
        String username,
        String email,
        String firstName,
        String lastName,
        boolean enabled,
        List<String> realmRoles
) {
}

