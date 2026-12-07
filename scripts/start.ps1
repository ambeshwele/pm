$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
docker build -t pm .
docker rm -f pm 2>$null
docker run -d --name pm -p 8080:8000 --env-file .env -v pm-data:/app/data pm
Write-Host "Running at http://localhost:8080"
