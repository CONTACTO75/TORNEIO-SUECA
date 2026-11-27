; Instalador do Torneio de Sueca (Windows)
; Gerar com: npm run instalador   (precisa do NSIS: makensis)
Unicode true
!include "MUI2.nsh"
!include "x64.nsh"

!define APPNAME "Torneio de Sueca"
!define EXENAME "TorneioSueca.exe"
!define VERSION "2.0.0"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TorneioSueca"

Name "${APPNAME}"
OutFile "..\release\Instalar-TorneioSueca.exe"
InstallDir "$PROGRAMFILES64\TorneioSueca"
InstallDirRegKey HKLM "Software\TorneioSueca" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2070 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=2070 "FileDescription" "Instalador do ${APPNAME}"
VIAddVersionKey /LANG=2070 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2070 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=2070 "LegalCopyright" "${APPNAME}"

!define MUI_ICON "icone.ico"
!define MUI_UNICON "icone.ico"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Instalar o ${APPNAME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente instala a aplicação de gestão do torneio neste computador.$\r$\n$\r$\nA aplicação funciona sem internet. Os telemóveis da organização ligam-se pelo Wi-Fi da sala.$\r$\n$\r$\nOs dados ficam em Documentos\Torneio de Sueca e não são apagados ao atualizar ou desinstalar."
!define MUI_FINISHPAGE_TITLE "Instalação concluída"
!define MUI_FINISHPAGE_TEXT "Já pode abrir o ${APPNAME} pelo atalho no Ambiente de Trabalho ou no menu Iniciar."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o ${APPNAME} agora"
!define MUI_FINISHPAGE_RUN_FUNCTION AbrirApp
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\LEIA-ME.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Ler as instruções"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Portuguese"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Este programa precisa de um Windows de 64 bits."
    Abort
  ${EndIf}
  SetRegView 64
FunctionEnd

; Abre a app como o utilizador normal (não como administrador),
; para os dados irem para os Documentos de quem a usa.
Function AbrirApp
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\${EXENAME}"'
FunctionEnd

Section "Instalar"
  ; Se a app estiver aberta (atualização), fecha-a antes de copiar.
  nsExec::Exec 'taskkill /F /IM ${EXENAME}'
  Sleep 800

  SetOutPath "$INSTDIR"
  File "..\release\${EXENAME}"
  File "icone.ico"
  File "..\release\LEIA-ME.txt"
  File "instalado.txt"

  ; Permitir que os telemóveis se liguem (redes privadas), sem o aviso da Firewall.
  nsExec::Exec 'netsh advfirewall firewall delete rule name="${APPNAME}"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="${APPNAME}" dir=in action=allow program="$INSTDIR\${EXENAME}" enable=yes profile=private,domain'

  SetShellVarContext all
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\icone.ico" 0
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Instruções.lnk" "$INSTDIR\LEIA-ME.txt"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Desinstalar.lnk" "$INSTDIR\Desinstalar.exe" "" "$INSTDIR\icone.ico" 0
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\icone.ico" 0

  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  WriteRegStr HKLM "Software\TorneioSueca" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayIcon" "$INSTDIR\icone.ico"
  WriteRegStr HKLM "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKLM "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${REGKEY}" "NoRepair" 1
SectionEnd

Function un.onInit
  SetRegView 64
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM ${EXENAME}'
  Sleep 800
  nsExec::Exec 'netsh advfirewall firewall delete rule name="${APPNAME}"'

  SetShellVarContext all
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"

  Delete "$INSTDIR\${EXENAME}"
  Delete "$INSTDIR\icone.ico"
  Delete "$INSTDIR\LEIA-ME.txt"
  Delete "$INSTDIR\instalado.txt"
  Delete "$INSTDIR\Desinstalar.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKLM "${REGKEY}"
  DeleteRegKey HKLM "Software\TorneioSueca"

  MessageBox MB_ICONINFORMATION "O ${APPNAME} foi desinstalado.$\r$\n$\r$\nOs dados dos torneios não foram apagados: continuam em Documentos\Torneio de Sueca."
SectionEnd
