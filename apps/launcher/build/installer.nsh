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
