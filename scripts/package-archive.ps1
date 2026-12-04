Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = "c:\samp"
$zipPath = "c:\samp\technomart-updated.zip"
$tempZip = "c:\samp\technomart-updated-temp.zip"

if (Test-Path $tempZip) { Remove-Item -Force $tempZip }

$excludeDirs = @("node_modules", ".git", ".expo", "dist", ".vite-temp", ".next")
$excludeFiles = @("technomart-updated.zip", "technomart-updated-temp.zip")

$allFiles = Get-ChildItem -Path $src -Recurse -File
$selectedFiles = New-Object System.Collections.Generic.List[System.IO.FileInfo]

foreach ($item in $allFiles) {
    $rel = $item.FullName.Substring($src.Length).TrimStart('\', '/')
    $parts = $rel.Split([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
    $skip = $false
    foreach ($p in $parts) {
        if ($excludeDirs -contains $p) {
            $skip = $true
            break
        }
    }
    if ($excludeFiles -contains $item.Name) {
        $skip = $true
    }
    if (-not $skip) {
        $selectedFiles.Add($item)
    }
}

Write-Host "Found $($selectedFiles.Count) source files to package into archive..."

$zip = [System.IO.Compression.ZipFile]::Open($tempZip, [System.IO.Compression.ZipArchiveMode]::Create)
foreach ($f in $selectedFiles) {
    $rel = $f.FullName.Substring($src.Length).TrimStart('\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
}
$zip.Dispose()

if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
Move-Item -Force $tempZip $zipPath

$finalItem = Get-Item $zipPath
$sizeMb = [math]::Round($finalItem.Length / 1MB, 2)
Write-Host "SUCCESS: Built $zipPath ($sizeMb MB, $($selectedFiles.Count) source files)"
