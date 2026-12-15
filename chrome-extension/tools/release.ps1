<#
  확장 프로그램 버전 올리기 + 배포용 zip 만들기

  사용 예)
    # 지금 버전 그대로 zip 만 만들기
    .\chrome-extension\tools\release.ps1

    # 버전을 올리고 zip 만들기 (patch: 1.1.0 → 1.1.1, minor: → 1.2.0, major: → 2.0.0)
    .\chrome-extension\tools\release.ps1 -Bump minor

  - manifest.json 의 "version" 을 바꿉니다.
  - CHANGELOG.md 에 새 버전 칸이 없으면 맨 위에 빈 칸을 만들어 줍니다. (내용은 직접 채우세요)
  - chrome-extension\dist\survey-to-forms-v<버전>.zip 을 만듭니다. (dist 폴더는 Git 에 올리지 않습니다)
#>
param(
  [ValidateSet('', 'patch', 'minor', 'major')]
  [string]$Bump = ''
)

$ErrorActionPreference = 'Stop'
$ext = Split-Path -Parent $PSScriptRoot
$manifestPath = Join-Path $ext 'manifest.json'
$changelogPath = Join-Path $ext 'CHANGELOG.md'
$utf8 = New-Object System.Text.UTF8Encoding $false

$manifest = [IO.File]::ReadAllText($manifestPath, $utf8)
if ($manifest -notmatch '"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"') { throw 'manifest.json 에서 version 을 찾지 못했어요.' }
$major = [int]$Matches[1]; $minor = [int]$Matches[2]; $patch = [int]$Matches[3]
$old = "$major.$minor.$patch"

switch ($Bump) {
  'major' { $major++; $minor = 0; $patch = 0 }
  'minor' { $minor++; $patch = 0 }
  'patch' { $patch++ }
}
$version = "$major.$minor.$patch"

if ($version -ne $old) {
  $manifest = [regex]::Replace($manifest, '"version"\s*:\s*"[^"]*"', "`"version`": `"$version`"", 1)
  [IO.File]::WriteAllText($manifestPath, $manifest, $utf8)
  Write-Host "버전: $old → $version"
}

$changelog = [IO.File]::ReadAllText($changelogPath, $utf8)
if ($changelog -notmatch [regex]::Escape("## [$version]")) {
  $today = Get-Date -Format 'yyyy-MM-dd'
  $entry = "## [$version] - $today`n`n### 추가`n- (여기에 바뀐 점을 적어 주세요)`n`n"
  $idx = $changelog.IndexOf('## [')
  $changelog = if ($idx -ge 0) { $changelog.Insert($idx, $entry) } else { $changelog + "`n" + $entry }
  [IO.File]::WriteAllText($changelogPath, $changelog, $utf8)
  Write-Host "CHANGELOG.md 에 [$version] 칸을 만들었어요. 바뀐 점을 채워 주세요."
}

if ($manifest -match '"client_id"\s*:\s*"[^"]*\.apps\.googleusercontent\.com"' -and $manifest -notmatch '여기에-클라이언트-ID') {
  Write-Host '참고: manifest.json 에 내 client_id 가 들어 있어요. zip 을 다른 사람에게 줄 때는 확인하세요.'
}

# 배포용 zip 만들기 (tools, dist 는 빼고)
$dist = Join-Path $ext 'dist'
$stage = Join-Path $dist "stage-$version"
$zipPath = Join-Path $dist "survey-to-forms-v$version.zip"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force $stage | Out-Null
Get-ChildItem $ext | Where-Object { $_.Name -notin @('tools', 'dist') } | ForEach-Object {
  Copy-Item $_.FullName -Destination $stage -Recurse
}
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
# 폴더 구분을 / 로 써야 크롬 웹 스토어 등에서 제대로 풀려요.
$zipFile = [IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  Get-ChildItem $stage -Recurse -File | ForEach-Object {
    $entry = $_.FullName.Substring($stage.Length + 1).Replace('\', '/')
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zipFile, $_.FullName, $entry)
  }
} finally { $zipFile.Dispose() }
Remove-Item -Recurse -Force $stage

Write-Host "만들었어요: $zipPath"
Write-Host "다음 단계: 바뀐 파일을 커밋하고  git tag ext-v$version  으로 버전 표시를 달아 주세요."
