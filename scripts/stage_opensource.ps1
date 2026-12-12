[CmdletBinding()]
param(
    [string] $Destination = (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Jarvis-Open-Source')
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$target = [IO.Path]::GetFullPath($Destination)
$desktop = [IO.Path]::GetFullPath([Environment]::GetFolderPath('DesktopDirectory'))
if (-not $target.StartsWith($desktop.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "Destination must be a child of the Desktop folder: $target"
}

if (Test-Path -LiteralPath $target) {
    $existing = (Resolve-Path -LiteralPath $target).Path
    if ($existing -ne $target) { throw "Refusing unexpected resolved destination: $existing" }
    $existingEnv = Get-ChildItem -LiteralPath $target -Recurse -Force -File -Filter '.env' -ErrorAction SilentlyContinue
    if ($existingEnv) {
        throw "A .env file already exists in the staging destination. Remove it from the staging copy before publishing."
    }
}
New-Item -ItemType Directory -Path $target -Force | Out-Null

$excludedDirectories = @(
    '.git', 'node_modules', 'dist', 'build', 'target', 'data', 'runtime', '__pycache__',
    '.cache', '.vite', '.turbo', 'dev-dist'
)

function Copy-SourceTree([string] $Source, [string] $DestinationPath) {
    New-Item -ItemType Directory -Path $DestinationPath -Force | Out-Null
    foreach ($entry in Get-ChildItem -LiteralPath $Source -Force) {
        if ($entry.PSIsContainer) {
            if ($excludedDirectories -contains $entry.Name) { continue }
            if ($entry.FullName -match '[\\/]scenes[\\/]ultron[\\/]audio$') { continue }
            if ($entry.FullName -match '[\\/]web[\\/]public[\\/]models$') { continue }
            Copy-SourceTree $entry.FullName (Join-Path $DestinationPath $entry.Name)
            continue
        }

        if ($entry.Name -eq '.env') { continue }
        if ($entry.Name.StartsWith('.env.') -and $entry.Name -ne '.env.example') { continue }
        if ($entry.Extension -in @('.pyc', '.pyo', '.log', '.tmp', '.pdb')) { continue }
        if ($entry.Name -eq '.DS_Store') { continue }
        Copy-Item -LiteralPath $entry.FullName -Destination (Join-Path $DestinationPath $entry.Name) -Force
    }
}

Copy-SourceTree $repoRoot $target

$stagedEnv = Get-ChildItem -LiteralPath $target -Recurse -Force -File -Filter '.env' -ErrorAction SilentlyContinue
if ($stagedEnv) { throw 'Safety check failed: a .env file was copied into the staging folder.' }
if (-not (Test-Path -LiteralPath (Join-Path $target 'server\.env.example'))) {
    throw 'Staged source is missing server/.env.example.'
}
if (-not (Test-Path -LiteralPath (Join-Path $target '.github\workflows\release.yml'))) {
    throw 'Staged source is missing the GitHub release workflow.'
}

Write-Output "Open-source source copy prepared at: $target"
Write-Output 'Excluded .env secrets, node_modules, generated outputs, downloaded models, and user data.'
