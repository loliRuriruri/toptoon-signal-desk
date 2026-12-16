[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$LocalRoot,
    [Parameter(Mandatory=$true)][string]$TrustFile
)
$ErrorActionPreference = 'Stop'
$publicUrl = 'https://github.com/loliRuriruri/toptoon-signal-desk.git'
$source = [IO.Path]::GetFullPath($LocalRoot)
$parent = [IO.Path]::GetDirectoryName($source.TrimEnd('\'))
$cache = [IO.Path]::GetFullPath((Join-Path $parent 'toptoon-local-publisher-cache'))
if ($source -eq $cache -or -not (Test-Path -LiteralPath $source -PathType Container)) { throw 'Invalid tracker source or publication workspace.' }
$expectedTools = @('scripts/build-local-mirror.mjs','scripts/mirror-ui.mjs','scripts/mirror-data.mjs')
$trust = Get-Content -LiteralPath $TrustFile -Raw -Encoding UTF8 | ConvertFrom-Json
if ($trust.repository -ne $publicUrl -or @($trust.files.PSObject.Properties).Count -ne $expectedTools.Count) { throw 'Invalid mirror toolchain trust record.' }
function Invoke-Git {
    param([string[]]$ArgList)
    $out = & git -C $cache @ArgList
    if ($LASTEXITCODE -ne 0) { throw ('Publication Git step failed: '+$ArgList[0]) }
    return $out
}
if (-not (Test-Path -LiteralPath $cache)) {
    & git clone --sparse --filter=blob:none --depth 1 --single-branch --branch main $publicUrl $cache
    if ($LASTEXITCODE -ne 0) { throw 'Cannot open the isolated public publication repository.' }
    Invoke-Git @('sparse-checkout','set','scripts','data','mirror-source') | Out-Null
}
$item = Get-Item -LiteralPath $cache -Force
if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.FullName -ne $cache) { throw 'Publication workspace is not an independent regular directory.' }
if ((Invoke-Git @('remote','get-url','origin')) -ne $publicUrl) { throw 'Publication remote does not match the approved existing repository.' }
if ((Invoke-Git @('branch','--show-current')) -ne 'main' -or @(Invoke-Git @('status','--porcelain')).Count) { throw 'The public publication workspace contains unexpected local work; not overwriting it.' }
Invoke-Git @('fetch','origin','main') | Out-Null
Invoke-Git @('merge','--ff-only','origin/main') | Out-Null
$base = Invoke-Git @('rev-parse','HEAD')
if ($base -ne (Invoke-Git @('rev-parse','origin/main'))) { throw 'Publication workspace has extra local commits; not pushing.' }
foreach ($rel in $expectedTools) {
    $expected = $trust.files.$rel
    if ($expected -notmatch '^[0-9a-f]{40}$' -or (Invoke-Git @('rev-parse',"$($base):$rel")) -ne $expected) {
        throw "Published mirror tool $rel has changed; verify the revised toolchain before exporting."
    }
}
if (-not (Test-Path -LiteralPath (Join-Path $cache 'mirror-source\manifest.json') -PathType Leaf)) {
    throw 'Public main has not enabled canonical mirror publication.'
}
& node (Join-Path $cache 'scripts\build-local-mirror.mjs') --export $source
if ($LASTEXITCODE -ne 0) { throw 'Safety validation of the local mirror failed; nothing was sent.' }
$paths = @('index.html','app.js','analytics-core.js','styles.css','manifest.json',
    'data/characters.js','data/character-activity.js','data/daily-rollup.js','data/character-cohort-rollup.js','data/stats.js','data/validation.js','data/official-signals.js','data/official-promotions.js','data/official-home-banners.js') | ForEach-Object {'mirror-source/'+$_}
$paths = @($paths | Where-Object {Test-Path -LiteralPath (Join-Path $cache $_) -PathType Leaf})
Invoke-Git (@('add','--')+$paths) | Out-Null
$staged = @(Invoke-Git @('diff','--cached','--name-only'))
if (@($staged | Where-Object {$_ -notin $paths}).Count) { throw 'Unexpected files staged; not publishing.' }
if (-not $staged.Count) { Write-Host 'Public canonical mirror source already matches this local snapshot.'; return }
Invoke-Git @('diff','--cached','--check') | Out-Null
Invoke-Git @('-c','user.name=TOPTOON Local Publisher','-c','user.email=toptoon-publisher@users.noreply.github.com','commit','-m','chore: update vetted local canonical snapshot') | Out-Null
if ((Invoke-Git @('rev-parse','HEAD^')) -ne $base) { throw 'Publication commit does not extend the verified public base.' }
Invoke-Git @('push','origin','HEAD:refs/heads/main') | Out-Null
Write-Host 'Sanitized local snapshot committed to approved public main; original local tree was not changed.'
