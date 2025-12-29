package com.example.fileservice.controller;

import com.example.fileservice.model.UserFavorite;
import com.example.fileservice.model.UserFavoriteId;
import com.example.fileservice.repository.FileMetadataRepository;
import com.example.fileservice.repository.UserFavoriteRepository;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping(path = "/favorites", produces = MediaType.APPLICATION_JSON_VALUE)
public class FavoriteController {

    private final UserFavoriteRepository favorites;
    private final FileMetadataRepository files;

    public FavoriteController(UserFavoriteRepository favorites, FileMetadataRepository files) {
        this.favorites = favorites;
        this.files = files;
    }

    @GetMapping
    public List<UUID> list(@RequestHeader(value = "X-User-Id", required = false) String userId) {
        requireUser(userId);
        return favorites.findAllByIdUserId(userId).stream()
                .map(UserFavorite::getId)
                .map(UserFavoriteId::getFileId)
                .toList();
    }

    @PostMapping("/{fileId}")
    public ResponseEntity<Void> add(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @PathVariable("fileId") UUID fileId
    ) {
        requireUser(userId);
        if (!files.existsById(fileId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND, "Book not found");
        }
        UserFavoriteId id = new UserFavoriteId(userId, fileId);
        if (!favorites.existsById(id)) {
            favorites.save(new UserFavorite(id, Instant.now()));
        }
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{fileId}")
    public ResponseEntity<Void> remove(
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @PathVariable("fileId") UUID fileId
    ) {
        requireUser(userId);
        favorites.deleteById(new UserFavoriteId(userId, fileId));
        return ResponseEntity.noContent().build();
    }

    private static void requireUser(String userId) {
        if (!StringUtils.hasText(userId)) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Missing user context");
        }
    }
}

