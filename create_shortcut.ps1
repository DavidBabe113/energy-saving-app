$app = Join-Path $PSScriptRoot 'app.py'
$pythonw = (Get-Command pythonw -ErrorAction Stop).Source
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Energy Saving App.lnk'))
$link.TargetPath = $pythonw
$link.Arguments = '"' + $app + '"'
$link.WorkingDirectory = $PSScriptRoot
$link.Save()
