!macro NSIS_HOOK_PREINSTALL
  IfSilent glint_discord_done
  MessageBox MB_YESNO|MB_ICONQUESTION "Join the Glint Discord?$\r$\n$\r$\nPress Yes to open discord.gg/glintnow. No Discord? Press No and Glint keeps installing." IDNO glint_discord_done
  ExecShell "open" "https://discord.gg/glintnow"
  glint_discord_done:
!macroend
