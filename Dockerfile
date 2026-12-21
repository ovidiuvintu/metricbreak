# syntax=docker/dockerfile:1
# Builds two images: the API (target api) and the web client (target client).
# The client proxies /api, /scalar, and /openapi to the API container.
#
# If antivirus or a proxy replaces HTTPS certificates, pass that CA at build time:
#   Set METRICBREAK_VERSION from package.json and METRICBREAK_BUILD_ID to the commit.
#   docker build --secret id=extra-ca,src=path/to/ca.crt --build-arg METRICBREAK_VERSION --build-arg METRICBREAK_BUILD_ID --target api -t metricbreak-api:<version> .
#   docker build --secret id=extra-ca,src=path/to/ca.crt --build-arg METRICBREAK_VERSION --build-arg METRICBREAK_BUILD_ID --target client -t metricbreak-client:<version> .

FROM node:22-bookworm-slim AS web
ARG METRICBREAK_VERSION
ARG METRICBREAK_BUILD_ID=local
ENV METRICBREAK_VERSION=$METRICBREAK_VERSION METRICBREAK_BUILD_ID=$METRICBREAK_BUILD_ID
WORKDIR /src/MetricBreak.Web
COPY src/MetricBreak.Web/package.json src/MetricBreak.Web/package-lock.json ./
RUN --mount=type=secret,id=extra-ca,required=false \
    if [ -s /run/secrets/extra-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra-ca; fi; \
    npm ci
COPY src/MetricBreak.Web/ ./
RUN test -n "$METRICBREAK_VERSION" || { echo "METRICBREAK_VERSION build argument is required"; exit 1; }
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-build
ARG METRICBREAK_VERSION
ARG METRICBREAK_BUILD_ID=local
ENV METRICBREAK_VERSION=$METRICBREAK_VERSION METRICBREAK_BUILD_ID=$METRICBREAK_BUILD_ID
WORKDIR /src
RUN --mount=type=secret,id=extra-ca,required=false \
    if [ -s /run/secrets/extra-ca ]; then \
      cp /run/secrets/extra-ca /usr/local/share/ca-certificates/extra-ca.crt \
      && update-ca-certificates; \
    fi
COPY Directory.Build.props Directory.Packages.props ./
COPY src/MetricBreak.Web/package.json src/MetricBreak.Web/package.json
COPY src/MetricBreak.SampleData/ src/MetricBreak.SampleData/
COPY src/MetricBreak.Domain/ src/MetricBreak.Domain/
COPY src/MetricBreak.Ingestion/ src/MetricBreak.Ingestion/
COPY src/MetricBreak.Api/ src/MetricBreak.Api/
RUN test -n "$METRICBREAK_VERSION" || { echo "METRICBREAK_VERSION build argument is required"; exit 1; }
RUN dotnet publish src/MetricBreak.Api/MetricBreak.Api.csproj \
    -c Release \
    -o /app/publish \
    --self-contained false \
    -p:UseAppHost=false \
    -p:SatelliteResourceLanguages=en

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS api
ARG METRICBREAK_VERSION
ARG METRICBREAK_BUILD_ID=local
LABEL org.opencontainers.image.title="MetricBreak API" \
      org.opencontainers.image.version=$METRICBREAK_VERSION \
      org.opencontainers.image.revision=$METRICBREAK_BUILD_ID
WORKDIR /app
COPY --from=api-build /app/publish ./
# Same two files the Windows package places beside the published app.
COPY LICENSE docs/THIRD_PARTY_NOTICES.md ./

USER root
RUN mkdir -p /var/lib/metricbreak \
    && chown app:app /var/lib/metricbreak

ENV ASPNETCORE_ENVIRONMENT=Production \
    XDG_DATA_HOME=/var/lib/metricbreak \
    METRICBREAK_WORKSPACE_DIR=/var/lib/metricbreak/workspace

EXPOSE 8080

USER app
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /api/projects/open HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n" >&3 && grep -q "200 OK" <&3'
ENTRYPOINT ["dotnet", "MetricBreak.Api.dll"]

FROM nginx:1.27-alpine AS client
ARG METRICBREAK_VERSION
ARG METRICBREAK_BUILD_ID=local
LABEL org.opencontainers.image.title="MetricBreak client" \
      org.opencontainers.image.version=$METRICBREAK_VERSION \
      org.opencontainers.image.revision=$METRICBREAK_BUILD_ID
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web /src/MetricBreak.Web/dist /usr/share/nginx/html
# Outside the web root, so nginx does not serve them.
COPY LICENSE docs/THIRD_PARTY_NOTICES.md /usr/share/metricbreak/
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
