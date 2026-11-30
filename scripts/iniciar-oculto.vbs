' Inicia o servidor do painel-dev sem janela (estilo 0 = oculto) e sem esperar.
' A pasta do projeto e descoberta a partir da localizacao deste arquivo.
Option Explicit
Dim fso, sh, raiz
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
raiz = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = raiz
' O node vem do PATH. Se o servidor ja estiver rodando, a 2a instancia sai sozinha.
sh.Run "node src/server.js", 0, False
