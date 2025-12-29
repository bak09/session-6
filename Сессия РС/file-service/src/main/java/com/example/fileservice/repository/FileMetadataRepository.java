package com.example.fileservice.repository;

import com.example.fileservice.model.FileMetadata;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface FileMetadataRepository extends JpaRepository<FileMetadata, UUID> {
    List<FileMetadata> findAllByOwnerId(String ownerId);

    Optional<FileMetadata> findByIdAndOwnerId(UUID id, String ownerId);

    @Query("""
            select f from FileMetadata f
            where (:q is null or :q = '' or lower(f.filename) like lower(concat('%', :q, '%')))
              and (:categoryId is null or f.category.id = :categoryId)
            order by f.createdAt desc
            """)
    List<FileMetadata> search(@Param("q") String q, @Param("categoryId") UUID categoryId);
}
