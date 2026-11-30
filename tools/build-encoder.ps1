param(
    [Parameter(Mandatory=$true)][string]$Python,
    [Parameter(Mandatory=$true)][string]$Output
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$archive=Join-Path $root 'third_party/Mortal-0cff2b5.tar.gz'
if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '6531F46BA2F2B40A69528BF5362F9C89294AD72521AEC4F59E208400C379E62C'){
    throw 'Unexpected Mortal source archive'
}
$dir=Join-Path $root 'build/encoder'
[void][IO.Directory]::CreateDirectory($dir)
tar.exe xf $archive -C $dir
if($LASTEXITCODE){throw 'Cannot unpack the encoder sources'}
$source=Join-Path $dir 'Mortal-0cff2b52982be5b1163aa9a62fb01f03ce91e0d2'
$env:PYO3_PYTHON=(Resolve-Path -LiteralPath $Python).Path
Push-Location -LiteralPath $source
try{cargo build --release --locked -p libriichi; if($LASTEXITCODE){throw 'Rust build failed'}}finally{Pop-Location}
$binary=Join-Path $source 'target/release/riichi.dll'
[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Output)))
Copy-Item -LiteralPath $binary -Destination $Output -Force
