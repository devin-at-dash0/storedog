# compile via gradle
FROM gradle:jdk11 AS temp_build_image
ENV APP_HOME=/usr/app/
WORKDIR $APP_HOME
COPY build.gradle settings.gradle $APP_HOME

COPY gradle $APP_HOME/gradle
COPY --chown=gradle:gradle . /home/gradle/src
USER root
RUN chown -R gradle /home/gradle/src

COPY . .
RUN gradle clean build

# app container
FROM alpine:latest
RUN apk --update add openjdk11-jre

ARG VCS_REPOSITORY_URL
ARG VCS_COMMIT_SHA
ARG OTEL_JAVA_AGENT_VERSION=2.30.0

ENV APP_HOME=/usr/app/ \
    ADS_SERVER_PORT=3030 \
    POSTGRES_PASSWORD=postgres \
    POSTGRES_USER=postgres \
    POSTGRES_HOST=postgres \
    OTEL_RESOURCE_ATTRIBUTES="vcs.repository.url.full=${VCS_REPOSITORY_URL},vcs.ref.head.revision=${VCS_COMMIT_SHA}"

WORKDIR $APP_HOME
COPY --from=temp_build_image $APP_HOME/build/libs/*.jar store-ads.jar

RUN wget -O opentelemetry-javaagent.jar "https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/v${OTEL_JAVA_AGENT_VERSION}/opentelemetry-javaagent.jar"

ENTRYPOINT ["java", "-javaagent:/usr/app/opentelemetry-javaagent.jar", "-jar", "store-ads.jar"]
