package com.example.fileservice.dto;

import java.time.Instant;
import java.util.UUID;

public record BookResponse(
        UUID id,
        String title,
        String contentType,
        long size,
        String status,
        Instant createdAt,
        UUID categoryId,
        String categoryName
) {
}

