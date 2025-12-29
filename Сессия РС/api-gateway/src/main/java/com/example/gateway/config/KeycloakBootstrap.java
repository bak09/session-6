package com.example.gateway.config;

import com.example.gateway.service.AuthService;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
public class KeycloakBootstrap {

    private final AuthService authService;

    public KeycloakBootstrap(AuthService authService) {
        this.authService = authService;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void bootstrap() {
        authService.bootstrapRoles().block();
    }
}

