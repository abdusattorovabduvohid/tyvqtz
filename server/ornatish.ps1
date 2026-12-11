# Установка на заводском сервере: ежедневная отправка отчёта склада из 1С
# на сайт. Запускать через ornatish.cmd (он сам попросит права администратора).
#
# Что делает:
#   1. спрашивает папку, куда 1С сохраняет отчёт;
#   2. кладёт yuborish.ps1 и kalit.txt в C:\hisobot и закрывает папку от
#      всех, кроме администраторов и SYSTEM;
#   3. создаёт задание «Hisobot yuborish» от SYSTEM: каждый день с 07:00 до
#      19:00 каждые 5 минут. Новый отчёт 1С уходит на сайт в течение 5 минут;
#   4. сразу делает пробную отправку и показывает результат.
# Повторный запуск безопасен: файлы и задание просто перезапишутся, а память
# об уже отправленном файле (yuborilgan.txt) остаётся — повторно он не уйдёт.

$ErrorActionPreference = "Stop"
$here     = $PSScriptRoot
# Системный диск — обычно C:, но на сервере он бывает другим или спрятан
# из «Этого компьютера» политикой; путь от этого не зависит.
$dest     = "$env:SystemDrive\hisobot"
$taskName = "Hisobot yuborish"
$from     = "07:00"   # первая проверка за день
$hours    = 12        # сколько часов проверять (до 19:00)
$every    = 5         # раз в сколько минут

function Say($text, $color = "Gray") { Write-Host $text -ForegroundColor $color }
function Done($code) { Write-Host ""; Read-Host "Oynani yopish uchun Enter bosing" | Out-Null; exit $code }

try {
    Say ""
    Say "=== Ombor hisobotini saytga yuborishni o'rnatish ===" Cyan
    Say ""

    $me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        Say "XATO: administrator sifatida ishga tushiring (o'ng tugma -> 'Запуск от имени администратора')." Red
        Done 1
    }

    foreach ($f in "yuborish.ps1", "kalit.txt") {
        if (-not (Test-Path "$here\$f")) {
            Say "XATO: '$f' topilmadi. Papkadagi hamma fayllarni birga ko'chiring." Red
            Done 1
        }
    }

    # ── 1. Папка 1С ──
    Say "1C hisobotni qaysi papkaga saqlaydi? To'liq yo'lini yozing, masalan: D:\hisobot" Cyan
    while ($true) {
        $src = (Read-Host "Papka").Trim().Trim('"').TrimEnd('\')
        if (-not $src -or -not (Test-Path -LiteralPath $src -PathType Container)) {
            Say "Bunday papka topilmadi. Qaytadan yozing." Yellow
            continue
        }
        # Задание работает от SYSTEM: сетевые диски (Z:\) и чужие шары ему
        # не видны. На самом сервере нужен локальный путь.
        if ($src.StartsWith("\\") -or ((Get-PSDrive -Name $src.Substring(0, 1) -ErrorAction SilentlyContinue).DisplayRoot -like "\\*")) {
            Say "Bu tarmoq yo'li. Serverning o'zidagi oddiy yo'lni yozing (masalan D:\hisobot)." Yellow
            continue
        }
        $last = Get-ChildItem -LiteralPath $src -Filter *.xlsx -File |
            Where-Object { -not $_.Name.StartsWith('~$') } |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 1
        if ($last) {
            Say ("Topildi: {0}  ({1})" -f $last.Name, $last.LastWriteTime.ToString("dd.MM.yyyy HH:mm")) Green
            break
        }
        $ans = Read-Host "Bu papkada .xlsx fayl yo'q. Baribir shu papka to'g'rimi? (ha / yo'q)"
        if ($ans -match '^(h|ha|y|yes|д|да)') { break }
    }

    # ── 2. Файлы ──
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item "$here\yuborish.ps1" "$dest\yuborish.ps1" -Force
    Copy-Item "$here\kalit.txt" "$dest\kalit.txt" -Force
    # Задание идёт от SYSTEM, значит править скрипт может только тот, кому
    # можно всё и так. Ключ тоже не для всех глаз. SID вместо имён групп —
    # на русской Windows «Administrators» называется «Администраторы».
    & icacls $dest /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" | Out-Null
    Say "Fayllar $dest papkasiga qo'yildi." Green

    # ── 3. Задание ──
    $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$dest\yuborish.ps1`" -Path `"$src`""
    $action    = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg
    $trigger   = New-ScheduledTaskTrigger -Daily -At $from
    # Ежедневному триггеру PowerShell 5.1 повтор напрямую не задаёт —
    # берём его у разового.
    $trigger.Repetition = (New-ScheduledTaskTrigger -Once -At $from `
        -RepetitionInterval (New-TimeSpan -Minutes $every) `
        -RepetitionDuration (New-TimeSpan -Hours $hours)).Repetition
    # StartWhenAvailable: если утром сервер был выключен — проверит, как включится.
    # IgnoreNew: прошлая проверка ещё идёт (медленная сеть) — новую не запускаем.
    $settings  = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 4)
    $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
        -Settings $settings -Principal $principal -Force | Out-Null
    $till = ([datetime]$from).AddHours($hours).ToString("HH:mm")
    Say "Vazifa qo'yildi: '$taskName', har kuni $from - $till, har $every daqiqada tekshiradi." Green

    # ── 4. Пробная проверка — тем же заданием, что и по расписанию ──
    Say ""
    Say "Sinov: hozir bir marta tekshiramiz (1-2 daqiqa)..." Cyan
    $statusFile = "$dest\holat.txt"
    Remove-Item -LiteralPath $statusFile -ErrorAction SilentlyContinue
    Start-ScheduledTask -TaskName $taskName
    $deadline = (Get-Date).AddMinutes(5)
    do {
        Start-Sleep -Seconds 3
        $state = (Get-ScheduledTask -TaskName $taskName).State
    } while (($state -eq "Running" -or -not (Test-Path $statusFile)) -and (Get-Date) -lt $deadline)

    $status = if (Test-Path $statusFile) { (Get-Content $statusFile -Encoding UTF8 | Select-Object -First 1) } else { "(natija yo'q)" }
    $c = if ($status -match "OK:") { "Green" } elseif ($status -match "XATO") { "Yellow" } else { "Gray" }
    Say "  $status" $c
    Say ""
    if ($status -match "OK:") {
        Say "Hammasi ishlayapti. Hisobot saytda: https://tyvqtz.uz/dashboard/hisobot" Green
    } elseif ($status -match "hali yo'q|allaqachon yuborilgan|hali yozyapti") {
        Say "O'rnatish tayyor. 1C yangi faylni saqlashi bilan 5 daqiqa ichida saytga tushadi." Green
    } else {
        Say "O'rnatish tayyor, lekin sinov o'tmadi. Yuqoridagi xatoni dasturchiga yuboring." Yellow
    }
    Done 0
} catch {
    Say "XATO: $($_.Exception.Message)" Red
    Done 1
}
