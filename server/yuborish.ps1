# Отправка отчёта склада из 1С на сайт.
#
# Планировщик заданий на заводском сервере запускает скрипт каждые 5 минут
# с 07:00 до 19:00. Скрипт смотрит самый свежий .xlsx в папке 1С и шлёт его,
# только если файл сегодняшний и ещё не отправлен. Поэтому отчёт попадает на
# сайт не позже чем через 5 минут после того, как 1С его сохранила, а один и
# тот же файл дважды не уходит. Пересохранили отчёт днём — уйдёт и новый.
# Ничего ставить не нужно: хватает PowerShell 5.1 из любого Windows Server.
#
# Ставит его ornatish.cmd: спрашивает папку 1С и создаёт задание.
# Ручной запуск для проверки:
#   powershell -ExecutionPolicy Bypass -File C:\hisobot\yuborish.ps1 -Path D:\hisobot
#
# Рядом со скриптом:
#   log.txt        — журнал: отправки и ошибки. Одинаковое сообщение пишется
#                    раз в день — иначе каждые 5 минут копилось бы «сегодняшнего
#                    файла ещё нет»;
#   holat.txt      — итог последней проверки, перезаписывается каждый раз;
#   yuborilgan.txt — какой файл отправлен последним (имя, время, размер).

param(
    # Где 1С сохраняет отчёт: папка или конкретный файл.
    # Если это папка — берём самый свежий .xlsx в ней: имя у отчёта меняется
    # («… 2026-12-09 15-18.xlsx», «… 2026-12-10 08-20.xlsx»).
    [string]$Path    = "D:\hisobot",
    [string]$Url     = "https://tyvqtz.uz/api/hisobot/upload",
    [string]$KeyFile = "$PSScriptRoot\kalit.txt",
    [string]$Log     = "$PSScriptRoot\log.txt"
)

$StatusFile = "$PSScriptRoot\holat.txt"
$SentFile   = "$PSScriptRoot\yuborilgan.txt"
$LastFile   = "$PSScriptRoot\oxirgi-xabar.txt"

function Read-Text($file) {
    if (Test-Path -LiteralPath $file) { return ([string](Get-Content -LiteralPath $file -Raw -Encoding UTF8)).Trim() }
    return ""
}

# Итог проверки. В holat.txt — всегда; в журнал — если сегодня такого
# сообщения ещё не было. -Quiet: только holat.txt («уже отправлен» и т. п.).
function Report([string]$text, [switch]$Quiet) {
    $now = Get-Date
    $line = "$($now.ToString('yyyy-MM-dd HH:mm:ss'))  $text"
    Set-Content -LiteralPath $StatusFile -Encoding UTF8 -Value $line
    if ($Quiet) { return }
    $mark = "$($now.ToString('yyyy-MM-dd'))|$text"
    if ((Read-Text $LastFile) -ne $mark) {
        Add-Content -LiteralPath $Log -Encoding UTF8 -Value $line
        Set-Content -LiteralPath $LastFile -Encoding UTF8 -Value $mark
    }
}

# Старый Windows Server по умолчанию не включает TLS 1.2, а Vercel принимает
# только его — без этой строки будет «Could not create SSL/TLS secure channel».
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if (-not (Test-Path -LiteralPath $KeyFile)) { Report "XATO: kalit fayli yo'q: $KeyFile"; exit 1 }
$key = (Read-Text $KeyFile)

$f = Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
if (-not $f) { Report "XATO: papka topilmadi: $Path"; exit 1 }
if ($f.PSIsContainer) {
    # «~$…» — временный файл, который Excel создаёт, пока отчёт открыт.
    $f = Get-ChildItem -LiteralPath $Path -Filter *.xlsx -File |
        Where-Object { -not $_.Name.StartsWith('~$') } |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $f) { Report "Papkada .xlsx fayl yo'q: $Path"; exit 0 }
}
$when = $f.LastWriteTime.ToString('dd.MM.yyyy HH:mm')

# Вчерашний файл не шлём: пусть сайт честно покажет, что сегодняшнего нет.
if ($f.LastWriteTime.Date -ne (Get-Date).Date) {
    Report "Bugungi fayl hali yo'q (oxirgisi: $when)"
    exit 0
}

# Файл моложе минуты 1С, возможно, ещё дописывает — заберём через 5 минут.
if ($f.LastWriteTime -gt (Get-Date).AddMinutes(-1)) {
    Report "1C faylni hali yozyapti, keyingi tekshiruvda yuboriladi: $($f.Name)" -Quiet
    exit 0
}

$id = "$($f.Name)|$($f.LastWriteTimeUtc.Ticks)|$($f.Length)"
if ((Read-Text $SentFile) -eq $id) {
    Report "Bugungi fayl allaqachon yuborilgan: $($f.Name) ($when)" -Quiet
    exit 0
}

# Сеть могла моргнуть — три попытки подряд. Не вышло — следующая проверка
# через 5 минут попробует снова.
$msg = ""
for ($i = 1; $i -le 3; $i++) {
    try {
        $headers = @{
            Authorization     = "Bearer $key"
            # Заголовки HTTP не переносят кириллицу — имя кодируем.
            "X-File-Name"     = [uri]::EscapeDataString($f.Name)
            "X-File-Modified" = $f.LastWriteTime.ToUniversalTime().ToString("o")
        }
        $res = Invoke-RestMethod -Uri $Url -Method Post -InFile $f.FullName `
            -ContentType "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" `
            -Headers $headers -TimeoutSec 60
        Set-Content -LiteralPath $SentFile -Encoding UTF8 -Value $id
        Report "OK: $($f.Name) yuborildi, $($res.rows) ta qator ($([math]::Round($f.Length / 1KB)) KB)"
        exit 0
    } catch {
        $msg = $_.Exception.Message
        $code = 0
        $resp = $_.Exception.Response
        if ($resp) {
            $code = [int]$resp.StatusCode
            # Понятную причину сайт кладёт в тело ответа ({"error": "..."}).
            # PowerShell 5.1 его сам не показывает — дочитываем поток вручную.
            try {
                $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
                $reader.BaseStream.Position = 0
                $reader.DiscardBufferedData()
                $err = ($reader.ReadToEnd() | ConvertFrom-Json).error
                if ($err) { $msg = $err }
            } catch { }
        }

        # 4xx — неверный ключ, не тот файл: повтор подряд не поможет.
        if ($code -ge 400 -and $code -lt 500) { Report "XATO ($code): $msg"; exit 1 }
        if ($i -lt 3) { Start-Sleep -Seconds 15 }
    }
}
Report "XATO: yuborilmadi ($msg). 5 daqiqadan keyin yana urinadi."
exit 1
