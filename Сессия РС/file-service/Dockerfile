# Build stage
FROM public.ecr.aws/docker/library/maven:3.9.9-eclipse-temurin-17 AS build
WORKDIR /workspace

COPY pom.xml ./pom.xml
COPY api-gateway/pom.xml ./api-gateway/pom.xml
COPY file-service/pom.xml ./file-service/pom.xml
COPY data-processing-service/pom.xml ./data-processing-service/pom.xml
RUN mvn -pl file-service -am dependency:go-offline

COPY . .
RUN mvn -pl file-service -am package -DskipTests

# Runtime stage
FROM public.ecr.aws/docker/library/eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /workspace/file-service/target/file-service-0.0.1-SNAPSHOT.jar app.jar
EXPOSE 8081
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
