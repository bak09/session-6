package com.example.fileservice.dto;

import java.util.UUID;

public record CategoryResponse(
        UUID id,
        String name
) {
}

