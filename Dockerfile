# syntax=docker/dockerfile:1
# Builds the web UI and API into one image. The running container serves
# both on port 8080 and does not call external services.
#
# If antivirus or a proxy replaces HTTPS certificates, pass that CA at build time:
#   docker build --secret id=extra-ca,src=path/to/ca.crt -t metricbreak:local .

FROM node:22-bookworm-slim AS web
WORKDIR /src/MetricBreak.Web
COPY src/MetricBreak.Web/package.json src/MetricBreak.Web/package-lock.json ./
RUN --mount=type=secret,id=extra-ca,required=false \
    if [ -s /run/secrets/extra-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra-ca; fi; \
    npm ci
COPY src/MetricBreak.Web/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
RUN --mount=type=secret,id=extra-ca,required=false \
    if [ -s /run/secrets/extra-ca ]; then \
      cp /run/secrets/extra-ca /usr/local/share/ca-certificates/extra-ca.crt \
      && update-ca-certificates; \
    fi
COPY Directory.Build.props Directory.Packages.props ./
COPY src/MetricBreak.Domain/ src/MetricBreak.Domain/
COPY src/MetricBreak.Ingestion/ src/MetricBreak.Ingestion/
COPY src/MetricBreak.Api/ src/MetricBreak.Api/
RUN dotnet publish src/MetricBreak.Api/MetricBreak.Api.csproj \
    -c Release \
    -o /app/publish \
    --self-contained false \
    -p:UseAppHost=false \
    -p:SatelliteResourceLanguages=en

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=api /app/publish ./
COPY --from=web /src/MetricBreak.Web/dist ./wwwroot

USER root
RUN mkdir -p /var/lib/metricbreak \
    && chown app:app /var/lib/metricbreak

ENV ASPNETCORE_ENVIRONMENT=Production \
    XDG_DATA_HOME=/var/lib/metricbreak

EXPOSE 8080

USER app
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /api/projects/open HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n" >&3 && grep -q "200 OK" <&3'
ENTRYPOINT ["dotnet", "MetricBreak.Api.dll"]
