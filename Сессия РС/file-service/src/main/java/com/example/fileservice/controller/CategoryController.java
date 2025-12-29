package com.example.fileservice.controller;

import com.example.fileservice.dto.CategoryRequest;
import com.example.fileservice.dto.CategoryResponse;
import com.example.fileservice.model.Category;
import com.example.fileservice.repository.CategoryRepository;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping(path = "/categories", produces = MediaType.APPLICATION_JSON_VALUE)
public class CategoryController {

    private final CategoryRepository repository;

    public CategoryController(CategoryRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<CategoryResponse> list(@RequestHeader(value = "X-User-Id", required = false) String userId) {
        requireUser(userId);
        return repository.findAll().stream()
                .sorted(Comparator.comparing(Category::getName, String.CASE_INSENSITIVE_ORDER))
                .map(CategoryController::toResponse)
                .toList();
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<CategoryResponse> create(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @Valid @RequestBody CategoryRequest request
    ) {
        requireUser(userId);
        requireAdmin(roles);

        String name = request.name().trim();
        repository.findByNameIgnoreCase(name).ifPresent(existing -> {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT, "Category already exists");
        });

        Category category = new Category(null, name, Instant.now());
        Category saved = repository.save(category);
        return ResponseEntity.ok(toResponse(saved));
    }

    @PatchMapping(path = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<CategoryResponse> rename(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @PathVariable("id") UUID id,
            @Valid @RequestBody CategoryRequest request
    ) {
        requireUser(userId);
        requireAdmin(roles);

        String name = request.name().trim();
        return repository.findById(id)
                .map(existing -> {
                    repository.findByNameIgnoreCase(name).ifPresent(dup -> {
                        if (!dup.getId().equals(existing.getId())) {
                            throw new ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT, "Category already exists");
                        }
                    });
                    existing.setName(name);
                    Category updated = repository.save(existing);
                    return ResponseEntity.ok(toResponse(updated));
                })
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Roles", required = false) String roles,
            @PathVariable("id") UUID id
    ) {
        requireUser(userId);
        requireAdmin(roles);

        if (!repository.existsById(id)) {
            return ResponseEntity.notFound().build();
        }
        repository.deleteById(id);
        return ResponseEntity.noContent().build();
    }

    private static void requireUser(String userId) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }
    }

    private static void requireAdmin(String rolesHeader) {
        if (!isAdmin(rolesHeader)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN, "Admin role required");
        }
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

    private static CategoryResponse toResponse(Category category) {
        return new CategoryResponse(category.getId(), category.getName());
    }
}

