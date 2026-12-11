# Установка на заводском сервере: ежедневная отправка отчёта склада из 1С
# на сайт. Запускать через ornatish.cmd (он сам попросит права администратора).
#
# Что делает:
#   1. спрашивает папку, куда 1С сохраняет отчёт;
#   2. кладёт yuborish.ps1 и kalit.txt в C:\hisobot и закрывает папку от
#      всех, кроме администраторов и SYSTEM;
#   3. создаёт задание «Hisobot yuborish» — каждый день в 08:57 от SYSTEM;
#   4. сразу делает пробную отправку и показывает результат.
# Повторный запуск безопасен: файлы и задание просто перезапишутся.

$ErrorActionPreference = "Stop"
$here     = $PSScriptRoot
# Системный диск — обычно C:, но на сервере он бывает другим или спрятан
# из «Этого компьютера» политикой; путь от этого не зависит.
$dest     = "$env:SystemDrive\hisobot"
$taskName = "Hisobot yuborish"
$time     = "08:57"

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
    $trigger   = New-ScheduledTaskTrigger -Daily -At $time
    # StartWhenAvailable: если в 08:57 сервер был выключен — отправит, как включится.
    $settings  = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
    $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
        -Settings $settings -Principal $principal -Force | Out-Null
    Say "Vazifa qo'yildi: '$taskName', har kuni soat $time da." Green

    # ── 4. Пробная отправка — тем же путём, что и по расписанию ──
    Say ""
    Say "Sinov: hozir bir marta yuboramiz (1-2 daqiqa)..." Cyan
    $logFile = "$dest\log.txt"
    $before = if (Test-Path $logFile) { (Get-Content $logFile -Encoding UTF8).Count } else { 0 }
    Start-ScheduledTask -TaskName $taskName
    $deadline = (Get-Date).AddMinutes(7)
    do {
        Start-Sleep -Seconds 3
        $state = (Get-ScheduledTask -TaskName $taskName).State
    } while ($state -eq "Running" -and (Get-Date) -lt $deadline)

    $lines = if (Test-Path $logFile) { @(Get-Content $logFile -Encoding UTF8) | Select-Object -Skip $before } else { @() }
    if (-not $lines) { $lines = @("(log bo'sh)") }
    foreach ($l in $lines) {
        $c = if ($l -match "OK:") { "Green" } elseif ($l -match "XATO") { "Yellow" } else { "Gray" }
        Say "  $l" $c
    }
    Say ""
    if ($lines -match "OK:") {
        Say "Hammasi ishlayapti. Hisobot saytda: https://tyvqtz.uz/dashboard/hisobot" Green
    } elseif ($lines -match "bugun yangilanmagan") {
        Say "O'rnatish tayyor. Bugungi fayl hali yo'q - bu normal: 1C ertalab saqlaganda o'zi yuboriladi." Green
    } else {
        Say "O'rnatish tayyor, lekin sinov yuborilmadi. Yuqoridagi xatoni dasturchiga yuboring." Yellow
    }
    Done 0
} catch {
    Say "XATO: $($_.Exception.Message)" Red
    Done 1
}
