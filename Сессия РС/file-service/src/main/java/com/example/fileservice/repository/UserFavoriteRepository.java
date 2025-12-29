package com.example.fileservice.repository;

import com.example.fileservice.model.UserFavorite;
import com.example.fileservice.model.UserFavoriteId;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface UserFavoriteRepository extends JpaRepository<UserFavorite, UserFavoriteId> {
    List<UserFavorite> findAllByIdUserId(String userId);

    boolean existsByIdUserIdAndIdFileId(String userId, UUID fileId);

    void deleteByIdUserIdAndIdFileId(String userId, UUID fileId);
}

