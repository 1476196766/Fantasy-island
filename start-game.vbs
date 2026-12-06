' ============================================================
'  Haidao Fishing - desktop launcher
'  Double click the desktop shortcut to start the local game
'  service silently, then open the game in an app-style window.
' ============================================================
Option Explicit

Dim sh, fso, base, url, q, nodeExe, edge, i, ok
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

base = fso.GetParentFolderName(WScript.ScriptFullName)
url = "http://127.0.0.1:4173/"
q = Chr(34)

nodeExe = FindNode()

' 1) start the static server in the background (hidden window)
sh.CurrentDirectory = base
On Error Resume Next
sh.Run q & nodeExe & q & " " & q & base & "\serve.mjs" & q, 0, False
If Err.Number <> 0 Then
  Err.Clear
  ' node not found: show a short message
  MsgBox "Cannot find Node.js on this computer." & vbCrLf & _
         "Please install Node.js first, then double click again.", 16, "Haidao Fishing"
  WScript.Quit 1
End If
On Error GoTo 0

' 2) wait until the server answers (max ~8s)
ok = False
For i = 1 To 32
  If ServerReady(url) Then
    ok = True
    Exit For
  End If
  WScript.Sleep 250
Next

If Not ok Then
  MsgBox "The game service did not start." & vbCrLf & _
         "Please run this file once more.", 48, "Haidao Fishing"
  WScript.Quit 1
End If

' 3) open the game in an app-style browser window (no address bar)
edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
If Not fso.FileExists(edge) Then edge = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"

If fso.FileExists(edge) Then
  sh.Run q & edge & q & " --app=" & url & " --window-size=1600,960", 1, False
Else
  sh.Run url, 1, False
End If

' ------------------------------------------------------------
Function FindNode()
  Dim p, ver
  p = "C:\Program Files\nodejs\node.exe"
  If fso.FileExists(p) Then FindNode = p : Exit Function
  p = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\nodejs\node.exe"
  If fso.FileExists(p) Then FindNode = p : Exit Function
  p = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.workbuddy\binaries\node\versions"
  If fso.FolderExists(p) Then
    For Each ver In fso.GetFolder(p).SubFolders
      If fso.FileExists(ver.Path & "\node.exe") Then
        FindNode = ver.Path & "\node.exe"
        Exit Function
      End If
    Next
  End If
  FindNode = "node"
End Function

Function ServerReady(u)
  Dim http
  ServerReady = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  If Err.Number <> 0 Then
    Err.Clear
    Set http = CreateObject("MSXML2.XMLHTTP")
  End If
  If Err.Number <> 0 Then
    Err.Clear
    Exit Function
  End If
  http.setTimeouts 400, 400, 400, 400
  http.open "GET", u, False
  http.send
  If Err.Number = 0 Then
    If http.status = 200 Then ServerReady = True
  End If
  Err.Clear
  On Error GoTo 0
End Function
