' O Agendador do Windows chama este arquivo: roda a copia do banco sem abrir janela
' e deixa o resultado em NEUROJITSU-BACKUPS\ultima-copia.txt
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
sh.CurrentDirectory = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
WScript.Quit sh.Run("cmd /c node scripts\copia-do-banco.mjs --avisar > ..\NEUROJITSU-BACKUPS\ultima-copia.txt 2>&1", 0, True)
