; Kaynak: electron-builder bu dosyayı installer script'inin başına ekler.
; MUI renk tanımları sayfa tanımlarından önce gelmeli → koyu tema burada.
!ifndef MUI_BGCOLOR
  !define MUI_BGCOLOR "0x0B0C10"
!endif
!ifndef MUI_TEXTCOLOR
  !define MUI_TEXTCOLOR "0xF6F1EB"
!endif
!ifndef MUI_WELCOMEPAGE_TITLE
  !define MUI_WELCOMEPAGE_TITLE "LastMC kurulumu"
!endif
!ifndef MUI_WELCOMEPAGE_TEXT
  !define MUI_WELCOMEPAGE_TEXT "LastMC launcher kurulacak. Kurulum klasörünü değiştirebilir, masaüstü kısayolu oluşturabilirsin."
!endif
!ifndef MUI_FINISHPAGE_TITLE
  !define MUI_FINISHPAGE_TITLE "Kurulum tamamlandı"
!endif
!ifndef MUI_FINISHPAGE_TEXT
  !define MUI_FINISHPAGE_TEXT "LastMC kuruldu. Sunucu adı ve tüm ayarlar panelden yönetilir; launcher açıldığında güncel yapılandırmayı kendisi çeker."
!endif
!ifndef MUI_FINISHPAGE_RUN_TEXT
  !define MUI_FINISHPAGE_RUN_TEXT "LastMC'yi şimdi başlat"
!endif

; LastMC kurulum betiği eklentileri (NSIS)
; Güncelleme sırasında önceki kurulumun kaldırıcısı korunur ki geri dönüş mümkün olsun.

!macro customInstall
  ; Başlat menüsüne Discord kısayolu (URL hedefli).
  CreateShortCut "$SMPrograms\LastMC Discord.lnk" "https://discord.gg/vAnTS8nqD"
!macroend

!macro customUnInstall
  ; Kullanıcı verileri (ayarlar, önbellek) silinmez.
  Delete "$SMPrograms\LastMC Discord.lnk"
!macroend
