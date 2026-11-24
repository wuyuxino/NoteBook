Dim fso, sh, p
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
p = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run """" & p & "\LocalNote.exe""", 0, False