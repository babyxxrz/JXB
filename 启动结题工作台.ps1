param(
 [string]$RepoPath = $PSScriptRoot,
 [string]$Python = 'python',
 [switch]$InstallDependencies
)
$ErrorActionPreference='Stop'
$server=Join-Path $RepoPath 'server'
if(-not(Test-Path (Join-Path $server 'app/main.py'))){throw "找不到 JXB 仓库，请通过 -RepoPath 指定路径。"}
if($Python -eq 'python' -and -not(Get-Command python -ErrorAction SilentlyContinue)){
 $localPython=Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
 if(Test-Path $localPython){$Python=$localPython}else{throw '未找到 Python，请通过 -Python 指定路径。'}
}
$env:JXB_DATA_DIR=Join-Path $PSScriptRoot '网页板端接入/workbench_data'
$env:JXB_BOARD_URL='http://127.0.0.1:9102'
$env:PYTHONDONTWRITEBYTECODE='1'
$deps=Join-Path $PSScriptRoot '网页板端接入/test_dependencies'
if(Test-Path (Join-Path $deps 'uvicorn')){$env:PYTHONPATH=$deps}
elseif($InstallDependencies){
 & $Python -m pip install -r (Join-Path $server 'requirements.txt')
 if($LASTEXITCODE -ne 0){throw '依赖安装失败。'}
}
& $Python -c 'import fastapi,uvicorn,httpx'
if($LASTEXITCODE -ne 0){throw '依赖不可用，请添加 -InstallDependencies 或核对 Python 环境。'}
Write-Host '请打开 http://127.0.0.1:8001/ ，保持本窗口运行。'
& $Python -m uvicorn app.main:app --app-dir $server --host 127.0.0.1 --port 8001
