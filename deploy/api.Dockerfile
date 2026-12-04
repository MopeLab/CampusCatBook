FROM mcr.microsoft.com/dotnet/sdk:10.0.404 AS build
WORKDIR /src
COPY global.json Directory.Build.props ./
COPY backend/Api/*.csproj backend/Api/packages.lock.json backend/Api/
RUN dotnet restore backend/Api --locked-mode
COPY backend/Api backend/Api
RUN dotnet publish backend/Api --no-restore -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0.15
ARG REVISION
LABEL org.opencontainers.image.revision=$REVISION
WORKDIR /app
COPY --from=build /out .
RUN mkdir /photos /keys && chown app:app /photos /keys
USER app
ENTRYPOINT ["dotnet","Api.dll"]
