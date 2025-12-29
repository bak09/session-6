package com.example.gateway.dto;

public record UpdateUserRequest(
        String username,
        String email,
        String firstName,
        String lastName,
        Boolean enabled
) {
}

