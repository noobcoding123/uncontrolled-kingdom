param([string]$OutputName = '失控王国-序章与农场-v0.8.0-Cocos工程.zip')
$ErrorActionPreference = 'Stop'
$workspaceRoot = Split-Path $PSScriptRoot -Parent
$gameRoot = Join-Path $workspaceRoot 'game'
$destination = [IO.Path]::GetFullPath((Join-Path $workspaceRoot $OutputName))
if (-not $destination.StartsWith($workspaceRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Archive must remain inside the project workspace.'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$packageFiles = @(Get-ChildItem -LiteralPath $gameRoot -File)
foreach ($folder in @('assets', 'settings', 'LICENSES', 'verification')) {
    $packageFiles += Get-ChildItem -LiteralPath (Join-Path $gameRoot $folder) -Recurse -File -Force
}
$archiveStream = [IO.File]::Open($destination, [IO.FileMode]::Create)
$archive = [IO.Compression.ZipArchive]::new($archiveStream, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in $packageFiles) {
        $relative = $file.FullName.Substring($gameRoot.Length + 1).Replace('\', '/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, ('game/' + $relative), [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally {
    $archive.Dispose()
    $archiveStream.Dispose()
}
Write-Output ('Packaged ' + $packageFiles.Count + ' files; excluded engine caches and logs.')
Get-Item -LiteralPath $destination | Select-Object Name, Length
