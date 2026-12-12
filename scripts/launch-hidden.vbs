Option Explicit

Dim fso, shell, projectDir, appData, logDir, logPath, command
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

projectDir = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
appData = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
logDir = fso.BuildPath(appData, "Jarvis")
If Not fso.FolderExists(logDir) Then fso.CreateFolder(logDir)
logPath = fso.BuildPath(logDir, "launcher.log")

shell.CurrentDirectory = projectDir
command = "cmd.exe /d /c npm run dev > """ & logPath & """ 2>&1"
shell.Run command, 0, False
