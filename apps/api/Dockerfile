# Spring Boot API. Repo kökünden: docker compose --profile app up -d --build
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
# Önce yalnız Gradle tanımları: bağımlılık katmanı kaynak değişmedikçe önbellekten gelir
COPY apps/api/gradlew apps/api/build.gradle apps/api/settings.gradle ./
COPY apps/api/gradle gradle
RUN chmod +x gradlew && ./gradlew --no-daemon dependencies > /dev/null
COPY apps/api/src src
RUN ./gradlew --no-daemon bootJar -x test && cp build/libs/*-SNAPSHOT.jar app.jar

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 10001 vet && mkdir -p /app/storage && chown vet /app/storage
COPY --from=build /src/app.jar app.jar
USER vet
EXPOSE 3000
ENV SERVER_PORT=3000 STORAGE_ROOT=/app/storage
HEALTHCHECK --interval=10s --timeout=3s --start-period=40s --retries=5 \
  CMD wget -qO- http://localhost:3000/actuator/health > /dev/null || exit 1
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
