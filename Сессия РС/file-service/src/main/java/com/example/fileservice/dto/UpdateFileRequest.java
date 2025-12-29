package com.example.fileservice.dto;

public record UpdateFileRequest(
        String filename,
        java.util.UUID categoryId
) {
}
