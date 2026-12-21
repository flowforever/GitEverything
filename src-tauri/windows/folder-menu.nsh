!define GE_FOLDER_VERB "Software\Classes\Directory\shell\GitEverything.OpenFolder"
!define GE_FOLDER_COMMAND '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --open-folder $\"%1\.$\"'

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${GE_FOLDER_VERB}" "MUIVerb" "Open in GitEverything"
  WriteRegStr SHCTX "${GE_FOLDER_VERB}" "Icon" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0'
  WriteRegStr SHCTX "${GE_FOLDER_VERB}" "MultiSelectModel" "Single"
  WriteRegStr SHCTX "${GE_FOLDER_VERB}\command" "" "${GE_FOLDER_COMMAND}"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ReadRegStr $0 SHCTX "${GE_FOLDER_VERB}\command" ""
  ${If} $0 == "${GE_FOLDER_COMMAND}"
    DeleteRegKey SHCTX "${GE_FOLDER_VERB}"
  ${EndIf}
!macroend
