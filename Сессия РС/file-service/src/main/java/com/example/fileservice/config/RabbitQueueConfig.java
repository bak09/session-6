package com.example.fileservice.config;

import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RabbitQueueConfig {

    @Bean
    public Queue processingQueue(@Value("${app.rabbit.queue:file.processing}") String queueName) {
        String deadLetterQueueName = queueName + ".dlq";
        return QueueBuilder.durable(queueName)
                .deadLetterExchange("")
                .deadLetterRoutingKey(deadLetterQueueName)
                .build();
    }

    @Bean
    public Queue processingDeadLetterQueue(@Value("${app.rabbit.queue:file.processing}") String queueName) {
        return QueueBuilder.durable(queueName + ".dlq").build();
    }
}

