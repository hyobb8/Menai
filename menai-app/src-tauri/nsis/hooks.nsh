!macro MENAI_EXT_PROGID EXT
  WriteRegStr SHCTX "Software\Classes\Menai.${EXT}\DefaultIcon" "" "$INSTDIR\ext-icons\${EXT}.ico,0"
  WriteRegStr SHCTX "Software\Classes\Menai.${EXT}" "TypeOverlay" ""
  DeleteRegValue SHCTX "Software\Classes\Menai.${EXT}\shell\open" ""
  DeleteRegValue SHCTX "Software\Classes\Menai.${EXT}" ""
  DeleteRegValue SHCTX "Software\Classes\Menai.${EXT}" "FriendlyTypeName"

  ; Preserve pre-Menai association backup across upgrades from Menai.Image/Video/Audio
  ReadRegStr $0 SHCTX "Software\Classes\.${EXT}" "Menai.${EXT}_backup"
  ${If} $0 == "Menai.Image"
    ReadRegStr $1 SHCTX "Software\Classes\.${EXT}" "Menai.Image_backup"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "Menai.${EXT}_backup" "$1"
  ${ElseIf} $0 == "Menai.Video"
    ReadRegStr $1 SHCTX "Software\Classes\.${EXT}" "Menai.Video_backup"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "Menai.${EXT}_backup" "$1"
  ${ElseIf} $0 == "Menai.Audio"
    ReadRegStr $1 SHCTX "Software\Classes\.${EXT}" "Menai.Audio_backup"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "Menai.${EXT}_backup" "$1"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro MENAI_EXT_PROGID "jpg"
  !insertmacro MENAI_EXT_PROGID "jpeg"
  !insertmacro MENAI_EXT_PROGID "png"
  !insertmacro MENAI_EXT_PROGID "gif"
  !insertmacro MENAI_EXT_PROGID "webp"
  !insertmacro MENAI_EXT_PROGID "bmp"
  !insertmacro MENAI_EXT_PROGID "avif"
  !insertmacro MENAI_EXT_PROGID "svg"
  !insertmacro MENAI_EXT_PROGID "ico"
  !insertmacro MENAI_EXT_PROGID "mp4"
  !insertmacro MENAI_EXT_PROGID "webm"
  !insertmacro MENAI_EXT_PROGID "mkv"
  !insertmacro MENAI_EXT_PROGID "ts"
  !insertmacro MENAI_EXT_PROGID "mp3"
  !insertmacro MENAI_EXT_PROGID "wav"
  !insertmacro MENAI_EXT_PROGID "ogg"
  !insertmacro MENAI_EXT_PROGID "flac"
  !insertmacro MENAI_EXT_PROGID "m4a"

  ; Clean up legacy shared ProgIDs so "Open with Menai" and "Menai ... file" never linger
  DeleteRegValue SHCTX "Software\Classes\Menai.Image\shell\open" ""
  DeleteRegValue SHCTX "Software\Classes\Menai.Image" ""
  WriteRegStr SHCTX "Software\Classes\Menai.Image" "TypeOverlay" ""

  DeleteRegValue SHCTX "Software\Classes\Menai.Video\shell\open" ""
  DeleteRegValue SHCTX "Software\Classes\Menai.Video" ""
  WriteRegStr SHCTX "Software\Classes\Menai.Video" "TypeOverlay" ""

  DeleteRegValue SHCTX "Software\Classes\Menai.Audio\shell\open" ""
  DeleteRegValue SHCTX "Software\Classes\Menai.Audio" ""
  WriteRegStr SHCTX "Software\Classes\Menai.Audio" "TypeOverlay" ""

  ; Keep "Menai" cleanly displayed in Windows "Open With" dialog while suppressing thumbnail overlays
  WriteRegStr HKCU "Software\Classes\Applications\Menai.exe" "FriendlyAppName" "Menai"
  WriteRegStr HKCU "Software\Classes\Applications\Menai.exe" "TypeOverlay" ""
  WriteRegStr HKCU "Software\Classes\Applications\menai.exe" "TypeOverlay" ""

  ; Also suppress overlay if legacy generic ProgIDs are registered
  ReadRegStr $0 SHCTX "Software\Classes\Image File\DefaultIcon" ""
  ${If} $0 != ""
    WriteRegStr SHCTX "Software\Classes\Image File" "TypeOverlay" ""
  ${EndIf}
  ReadRegStr $0 SHCTX "Software\Classes\Video File\DefaultIcon" ""
  ${If} $0 != ""
    WriteRegStr SHCTX "Software\Classes\Video File" "TypeOverlay" ""
  ${EndIf}
  ReadRegStr $0 SHCTX "Software\Classes\Audio File\DefaultIcon" ""
  ${If} $0 != ""
    WriteRegStr SHCTX "Software\Classes\Audio File" "TypeOverlay" ""
  ${EndIf}

  !insertmacro UPDATEFILEASSOC
!macroend
