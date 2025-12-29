package com.example.fileservice.controller;

import com.example.fileservice.dto.UpdateStatusRequest;
import com.example.fileservice.dto.UpdateFileRequest;
import com.example.fileservice.dto.BookResponse;
import com.example.fileservice.model.FileMetadata;
import com.example.fileservice.repository.FileMetadataRepository;
import com.example.fileservice.repository.CategoryRepository;
import com.example.fileservice.service.MinioService;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@RestController
@RequestMapping(path = "/files", produces = MediaType.APPLICATION_JSON_VALUE)
public class FileController {

    private final FileMetadataRepository repository;
    private final RabbitTemplate rabbitTemplate;
    private final String processingQueue;
    private final MinioService minioService;
    private final String bucket;
    private final String internalApiKey;
    private final CategoryRepository categoryRepository;

    public FileController(
            FileMetadataRepository repository,
            RabbitTemplate rabbitTemplate,
            MinioService minioService,
            @Value("${app.rabbit.queue:file.processing}") String processingQueue,
            @Value("${minio.bucket:uploads}") String bucket,
            @Value("${internal.api-key:}") String internalApiKey,
            CategoryRepository categoryRepository
    ) {
        this.repository = repository;
        this.rabbitTemplate = rabbitTemplate;
        this.minioService = minioService;
        this.processingQueue = processingQueue;
        this.bucket = bucket;
        this.internalApiKey = internalApiKey;
        this.categoryRepository = categoryRepository;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public FileMetadata upload(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "categoryId", required = false) UUID categoryId
    ) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }
        if (!isAdmin(roles)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN, "Admin role required");
        }

        Optional<com.example.fileservice.model.Category> category = Optional.empty();
        if (categoryId != null) {
            category = categoryRepository.findById(categoryId);
            if (category.isEmpty()) {
                throw new ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Category not found");
            }
        }

        String objectName = UUID.randomUUID() + "_" + file.getOriginalFilename();
        minioService.upload(objectName, file);

        FileMetadata metadata = new FileMetadata(
                null,
                userId,
                file.getOriginalFilename(),
                file.getContentType(),
                file.getSize(),
                "QUEUED",
                Instant.now(),
                objectName,
                category.orElse(null)
        );
        FileMetadata saved = repository.save(metadata);
        rabbitTemplate.convertAndSend(processingQueue, buildProcessingMessage(saved));
        return saved;
    }

    @GetMapping
    public List<BookResponse> list(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestParam(value = "q", required = false) String q,
            @RequestParam(value = "categoryId", required = false) UUID categoryId
    ) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }
        return repository.search(q, categoryId).stream()
                .map(FileController::toBookResponse)
                .toList();
    }

    @GetMapping("/{id}")
    public ResponseEntity<BookResponse> getById(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @PathVariable("id") UUID id
    ) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }

        return repository.findById(id)
                .map(FileController::toBookResponse)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/{id}/download")
    public ResponseEntity<?> download(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @PathVariable("id") UUID id
    ) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }

        return repository.findById(id)
                .map(meta -> minioService.download(meta.getObjectName(), meta.getFilename(), meta.getContentType()))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @PatchMapping(path = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<FileMetadata> update(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @PathVariable("id") UUID id,
            @RequestBody UpdateFileRequest request
    ) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }
        if (!isAdmin(roles)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN, "Admin role required");
        }

        return repository.findById(id)
                .map(existing -> {
                    if (request != null && StringUtils.hasText(request.filename())) {
                        existing.setFilename(request.filename().trim());
                    }
                    if (request != null && request.categoryId() != null) {
                        categoryRepository.findById(request.categoryId())
                                .ifPresentOrElse(
                                        existing::setCategory,
                                        () -> {
                                            throw new ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "Category not found");
                                        }
                                );
                    }
                    FileMetadata updated = repository.save(existing);
                    return ResponseEntity.ok(updated);
                })
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @PatchMapping(path = "/{id}/status", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<FileMetadata> updateStatus(
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @RequestHeader(value = "X-Internal-Api-Key", required = false) String providedInternalApiKey,
            @PathVariable("id") UUID id,
            @RequestBody UpdateStatusRequest request
    ) {
        if (StringUtils.hasText(internalApiKey) && !internalApiKey.equals(providedInternalApiKey) && !isAdmin(roles)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN, "Internal API key required");
        }

        return repository.findById(id)
                .map(existing -> {
                    existing.setStatus(request.status());
                    FileMetadata updated = repository.save(existing);
                    return ResponseEntity.ok(updated);
                })
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @PathVariable("id") UUID id
    ) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }
        if (!isAdmin(roles)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN, "Admin role required");
        }

        return repository.findById(id)
                .map(existing -> {
                    minioService.delete(existing.getObjectName());
                    repository.delete(existing);
                    return ResponseEntity.noContent().<Void>build();
                })
                .orElseGet(() -> ResponseEntity.notFound().<Void>build());
    }

    private static boolean isAdmin(String rolesHeader) {
        if (!StringUtils.hasText(rolesHeader)) {
            return false;
        }
        for (String role : rolesHeader.split(",")) {
            if ("ADMIN".equalsIgnoreCase(role.trim())) {
                return true;
            }
        }
        return false;
    }

    private Map<String, Object> buildProcessingMessage(FileMetadata metadata) {
        Map<String, Object> map = new HashMap<>();
        map.put("id", metadata.getId().toString());
        map.put("objectName", metadata.getObjectName());
        map.put("bucket", bucket);
        return map;
    }

    private static BookResponse toBookResponse(FileMetadata meta) {
        com.example.fileservice.model.Category category = meta.getCategory();
        return new BookResponse(
                meta.getId(),
                meta.getFilename(),
                meta.getContentType(),
                meta.getSize(),
                meta.getStatus(),
                meta.getCreatedAt(),
                category != null ? category.getId() : null,
                category != null ? category.getName() : null
        );
    }
}
